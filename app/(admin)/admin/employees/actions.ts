"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { Prisma, Role, UserStatus } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { config } from "@/lib/config";
import { prisma } from "@/lib/db";
import { isAllowedCompanyEmail, normalizeEmail } from "@/lib/domain/email";
import {
  canChangeOwnSensitiveField,
  canDeactivateOrDemote,
  canDeleteUser,
} from "@/lib/domain/employee-guard";
import { generateTempPassword } from "@/lib/domain/password";
import { getHireMonthInfoKst, prorateOnHire } from "@/lib/domain/prorate";
import { deleteUserCascade } from "@/lib/services/user-delete-service";

// 관리자의 직원 등록/재발급 서버 액션.
// 공통 규칙(코딩 표준):
//  - 권한은 진입부에서: 첫 줄 requireRole("ADMIN")
//  - 입력은 Zod 로 검증
//  - 평문 비밀번호는 DB·로그에 남기지 않는다 → 생성 직후 화면 1회 표시용으로만 반환.

export type CreateEmployeeState = {
  ok: boolean;
  message?: string;
  // 등록 성공 시 화면에 1회 표시할 임시 비밀번호(평문). 새로고침되면 사라진다.
  tempPassword?: string;
  createdName?: string;
  createdEmail?: string;
};

export type ResetPasswordResult = {
  ok: boolean;
  message?: string;
  tempPassword?: string;
  resetName?: string;
  resetEmail?: string;
};

// 입력 스키마. 메시지는 한국어(서버 경계 재검증).
const CreateEmployeeSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요.").max(50, "이름은 50자 이내로 입력하세요."),
  email: z
    .string()
    .trim()
    .min(1, "이메일을 입력하세요.")
    .email("이메일 형식이 올바르지 않습니다."),
  hireDate: z
    .string()
    .min(1, "입사일을 입력하세요.")
    .regex(/^\d{4}-\d{2}-\d{2}$/, "입사일은 YYYY-MM-DD 형식이어야 합니다."),
  role: z.enum(["EMPLOYEE", "ADMIN"], {
    errorMap: () => ({ message: "역할은 사원 또는 관리자만 선택할 수 있습니다." }),
  }),
});

// 신규 직원 등록. 성공 시 평문 임시 비밀번호를 1회 반환.
export async function createEmployee(
  _prev: CreateEmployeeState,
  formData: FormData,
): Promise<CreateEmployeeState> {
  // 1) 권한 가드(첫 줄)
  await requireRole("ADMIN");

  // 2) Zod 입력 검증
  const parsed = CreateEmployeeSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    hireDate: formData.get("hireDate") ?? "",
    role: formData.get("role") ?? "",
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? "입력값이 올바르지 않습니다.";
    return { ok: false, message: first };
  }
  const { name, email, hireDate, role } = parsed.data;

  // 3) 회사 도메인 확인 (lib/config 경유)
  if (!isAllowedCompanyEmail(email, config.allowedEmailDomain)) {
    return {
      ok: false,
      message: `회사 이메일(@${config.allowedEmailDomain})로만 등록할 수 있습니다.`,
    };
  }

  // 4) 저장용 정규화 (1.2 QA 권고 반영: trim + 소문자)
  const normalizedEmail = normalizeEmail(email);

  // 5) 입사일 파싱 (YYYY-MM-DD 자정 KST 기준)
  const hireDateTime = new Date(`${hireDate}T00:00:00+09:00`);
  if (Number.isNaN(hireDateTime.getTime())) {
    return { ok: false, message: "입사일이 올바른 날짜가 아닙니다." };
  }

  // 6) 정규화된 이메일로 중복 검사(대소문자 무시: 이미 소문자화됨) — AC5
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    return {
      ok: false,
      message: "이미 같은 이메일로 등록된 직원이 있습니다.",
    };
  }

  // 7) 임시 비밀번호 생성 → bcrypt 해시(평문은 DB·로그 미저장)
  const tempPassword = generateTempPassword();
  const hashedPassword = await bcrypt.hash(tempPassword, 10);

  // 8) 사용자 + 입사월 일할 지급 거래내역(INITIAL_PRORATE) 을 한 트랜잭션에서 생성.
  //    - 부분 성공 금지(AC7): User 만 생기고 거래내역이 빠지면 그 직원의 잔액이 영구히
  //      fallback 20,000 으로 표시되어 사실과 불일치. P2002(중복 이메일) 는 트랜잭션 밖에서
  //      catch 해 자동 롤백 신뢰.
  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          name,
          hashedPassword,
          role: role as Role,
          hireDate: hireDateTime,
          // mustChangePassword/status 는 스키마 기본값(true/ACTIVE) 사용
        },
        select: { id: true, name: true, email: true },
      });

      // 입사월 정보(KST) → 일할 지급액 (규정 7.1조 / PRD FR9)
      const { yearMonth, hireDay, daysInMonth } =
        getHireMonthInfoKst(hireDateTime);
      const prorateKrw = prorateOnHire({ hireDay, daysInMonth });

      await tx.personalLedger.create({
        data: {
          userId: user.id,
          yearMonth,
          type: "INITIAL_PRORATE",
          amount: prorateKrw, // 양수 — 지급
          memo: `입사일 일할 지급 (${hireDay}/${daysInMonth}일)`,
        },
      });

      return user;
    });

    return {
      ok: true,
      tempPassword,
      createdName: created.name,
      createdEmail: created.email,
    };
  } catch (error) {
    // 동시성 — 사전 조회와 create 사이에 다른 요청이 먼저 들어온 경우(P2002).
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        ok: false,
        message: "이미 같은 이메일로 등록된 직원이 있습니다.",
      };
    }
    throw error;
  }
}

// 비밀번호 재발급. 임시 비번 발급만 수행하고 역할·상태는 건드리지 않는다.
// (관리자 본인 계정 보호: 잠금/역할 변경 없음)
export async function resetPassword(userId: string): Promise<ResetPasswordResult> {
  await requireRole("ADMIN");

  if (!userId || typeof userId !== "string") {
    return { ok: false, message: "대상 사용자가 지정되지 않았습니다." };
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true },
  });
  if (!target) {
    return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
  }

  const tempPassword = generateTempPassword();
  const hashedPassword = await bcrypt.hash(tempPassword, 10);

  await prisma.user.update({
    where: { id: target.id },
    data: {
      hashedPassword,
      mustChangePassword: true,
    },
  });

  return {
    ok: true,
    tempPassword,
    resetName: target.name,
    resetEmail: target.email,
  };
}

// ─── 직원 정보 수정 (1.5) ────────────────────────────────────────
// 4개 필드(이름·입사일·역할·재직 상태)만 수정한다. 이메일은 입력 자체를 받지 않음(AC2 불변).

export type UpdateEmployeeState = {
  ok: boolean;
  message?: string;
};

const UpdateEmployeeSchema = z.object({
  userId: z.string().min(1, "대상 사용자가 지정되지 않았습니다."),
  name: z
    .string()
    .trim()
    .min(1, "이름을 입력하세요.")
    .max(50, "이름은 50자 이내로 입력하세요."),
  hireDate: z
    .string()
    .min(1, "입사일을 입력하세요.")
    .regex(/^\d{4}-\d{2}-\d{2}$/, "입사일은 YYYY-MM-DD 형식이어야 합니다."),
  role: z.enum(["EMPLOYEE", "ADMIN"], {
    errorMap: () => ({ message: "역할은 사원 또는 관리자만 선택할 수 있습니다." }),
  }),
  status: z.enum(["ACTIVE", "INACTIVE"], {
    errorMap: () => ({ message: "재직 상태는 ACTIVE 또는 INACTIVE 만 선택할 수 있습니다." }),
  }),
});

// 직원 정보 수정. 본인 보호 + 마지막 ACTIVE 관리자 보호를 함께 적용한다.
export async function updateEmployee(input: {
  userId: string;
  name: string;
  hireDate: string;
  role: Role;
  status: UserStatus;
}): Promise<UpdateEmployeeState> {
  // 1) 권한 가드(첫 줄)
  const actor = await requireRole("ADMIN");

  // 2) Zod 입력 검증
  const parsed = UpdateEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? "입력값이 올바르지 않습니다.";
    return { ok: false, message: first };
  }
  const { userId, name, hireDate, role, status } = parsed.data;

  // 3) 대상 사용자 조회
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, status: true },
  });
  if (!target) {
    return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
  }

  // 4) 본인 보호(AC5): 본인이 본인의 role/status 를 바꾸려는 시도 차단.
  if (actor.id === userId) {
    if (role !== target.role) {
      const r = canChangeOwnSensitiveField(actor.id, userId, "role");
      if (!r.ok) return { ok: false, message: r.message };
    }
    if (status !== target.status) {
      const r = canChangeOwnSensitiveField(actor.id, userId, "status");
      if (!r.ok) return { ok: false, message: r.message };
    }
  }

  // 5) 마지막 ACTIVE 관리자 보호(AC5).
  //    대상이 현재 ADMIN+ACTIVE 이고, 변경 결과가 그 상태를 깨뜨릴 때만 카운트 조회.
  const breaksAdminActive =
    target.role === "ADMIN" &&
    target.status === "ACTIVE" &&
    !(role === "ADMIN" && status === "ACTIVE");

  if (breaksAdminActive) {
    const otherActiveAdminCount = await prisma.user.count({
      where: { role: "ADMIN", status: "ACTIVE", id: { not: userId } },
    });
    const r = canDeactivateOrDemote({
      targetUserId: userId,
      targetCurrentRole: target.role,
      targetCurrentStatus: target.status,
      change: { role, status },
      otherActiveAdminCount,
    });
    if (!r.ok) return { ok: false, message: r.message };
  }

  // 6) 입사일 파싱(KST 자정 기준 — createEmployee 와 동일 패턴)
  const hireDateTime = new Date(`${hireDate}T00:00:00+09:00`);
  if (Number.isNaN(hireDateTime.getTime())) {
    return { ok: false, message: "입사일이 올바른 날짜가 아닙니다." };
  }

  // 7) 입사일이 실제로 바뀌었는지 확인 (Date.getTime() 비교 — KST 자정 동일 시점이면 변경 없음).
  //    바뀌었으면 입사월 INITIAL_PRORATE 재계산이 필요한지 SPEND 카운트로 분기.
  const target2 = await prisma.user.findUnique({
    where: { id: userId },
    select: { hireDate: true },
  });
  const hireDateChanged =
    target2 != null &&
    target2.hireDate.getTime() !== hireDateTime.getTime();

  let recalcNotice: string | undefined; // 결과 메시지에 덧붙일 안내 (분기 1 또는 2)

  // 8) 업데이트 — 세 분기:
  //    (8-A) 입사일 변경 + SPEND 0건 → 트랜잭션으로 user.update + INITIAL_PRORATE 재계산
  //    (8-B) 입사일 변경 + SPEND ≥1건 → user.update 만, INITIAL_PRORATE 손대지 않음(경고)
  //    (8-C) 입사일 무변경 → 기존 단발 user.update
  try {
    if (hireDateChanged) {
      // 새 입사일 기준 yearMonth · 일할액
      const newInfo = getHireMonthInfoKst(hireDateTime);
      const newProrateKrw = prorateOnHire({
        hireDay: newInfo.hireDay,
        daysInMonth: newInfo.daysInMonth,
      });

      // 기존 INITIAL_PRORATE 행 조회 (어느 yearMonth 에 있는지 확인)
      const existingProrate = await prisma.personalLedger.findFirst({
        where: { userId, type: "INITIAL_PRORATE" },
        select: { id: true, yearMonth: true, amount: true },
      });

      // 입사월(들) 의 SPEND 카운트 — 기존 yearMonth + 새 yearMonth 둘 다 체크
      const spendYearMonths = [
        existingProrate?.yearMonth,
        newInfo.yearMonth,
      ].filter((ym): ym is string => !!ym);
      const spendCount =
        spendYearMonths.length === 0
          ? 0
          : await prisma.personalLedger.count({
              where: {
                userId,
                type: "SPEND",
                yearMonth: { in: spendYearMonths },
              },
            });

      if (spendCount === 0) {
        // 분기 1 — 미사용: 자동 재계산
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: { name, hireDate: hireDateTime, role, status },
          });
          if (existingProrate) {
            await tx.personalLedger.delete({
              where: { id: existingProrate.id },
            });
          }
          await tx.personalLedger.create({
            data: {
              userId,
              yearMonth: newInfo.yearMonth,
              type: "INITIAL_PRORATE",
              amount: newProrateKrw,
              memo: `입사일 일할 지급 (${newInfo.hireDay}/${newInfo.daysInMonth}일) — 입사일 수정 반영`,
            },
          });
        });

        const oldAmount = existingProrate?.amount ?? 0;
        recalcNotice = ` 일할 지급액이 ${oldAmount.toLocaleString(
          "ko-KR",
        )}원에서 ${newProrateKrw.toLocaleString("ko-KR")}원으로 갱신되었습니다.`;
      } else {
        // 분기 2 — 사용 내역 있음: user 만 업데이트, INITIAL_PRORATE 손대지 않음
        await prisma.user.update({
          where: { id: userId },
          data: { name, hireDate: hireDateTime, role, status },
        });
        recalcNotice =
          " ※ 이미 사용 내역이 있어 입사일 일할 지급액은 그대로 유지됩니다. 차액은 정산 단계에서 별도 보정됩니다.";
      }
    } else {
      // 입사일 변경 없음 — 기존 흐름 그대로 (이름·역할·상태만 갱신)
      await prisma.user.update({
        where: { id: userId },
        data: { name, hireDate: hireDateTime, role, status },
      });
    }
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      // update 시점에 대상이 사라진 경우(매우 드문 동시성) — 트랜잭션 자동 롤백.
      return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
    }
    throw error;
  }

  // 9) 목록 즉시 갱신
  revalidatePath("/admin/employees");

  return {
    ok: true,
    message: `직원 정보가 수정되었습니다.${recalcNotice ?? ""}`,
  };
}

// ─── 계정 영구 삭제 ──────────────────────────────────────────────
// 퇴사(INACTIVE)는 기록을 보존한 채 비활성화만 하지만, 삭제는 계정과 관련 데이터를
// 영구히 지운다(되돌릴 수 없음). 잘못 만든 계정·테스트 계정 정리가 주 용도.
// 정책(사용자 결정): 잔액·정산 기록이 있어도 경고 후 강제 삭제 허용 — 경고·확인은 UI 담당,
// 여기서는 잠금 위험(본인·마지막 활성 관리자)만 가드로 막고 cascade 서비스를 호출한다.

export type DeleteEmployeeState = {
  ok: boolean;
  message?: string;
};

export async function deleteEmployee(userId: string): Promise<DeleteEmployeeState> {
  // 1) 권한 가드(첫 줄)
  const actor = await requireRole("ADMIN");

  if (!userId || typeof userId !== "string") {
    return { ok: false, message: "대상 사용자가 지정되지 않았습니다." };
  }

  // 2) 대상 조회
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true },
  });
  if (!target) {
    return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
  }

  // 3) 잠금 위험 가드 — 마지막 활성 관리자 보호용 카운트는 대상이 ADMIN 일 때만 의미가 있다.
  const otherActiveAdminCount =
    target.role === "ADMIN"
      ? await prisma.user.count({
          where: { role: "ADMIN", status: "ACTIVE", id: { not: userId } },
        })
      : 0; // EMPLOYEE 면 가드가 카운트를 보지 않으므로 0 으로 충분.
  const guard = canDeleteUser({
    actorId: actor.id,
    targetUserId: userId,
    targetRole: target.role,
    otherActiveAdminCount,
  });
  if (!guard.ok) {
    return { ok: false, message: guard.message };
  }

  // 4) cascade 삭제(트랜잭션 + 파일 정리)
  try {
    const deleted = await deleteUserCascade(userId);
    revalidatePath("/admin/employees");

    // 무엇이 함께 지워졌는지 간단 요약(0 인 항목은 생략).
    const parts: string[] = [];
    if (deleted.personalLedger > 0) parts.push(`잔액기록 ${deleted.personalLedger}건`);
    if (deleted.purchaseRequests > 0) parts.push(`구매신청 ${deleted.purchaseRequests}건`);
    if (deleted.expenses > 0) parts.push(`사용내역 ${deleted.expenses}건`);
    if (deleted.attachments > 0) parts.push(`첨부 ${deleted.attachments}건`);
    const detail = parts.length > 0 ? ` (함께 삭제: ${parts.join(", ")})` : "";

    return {
      ok: true,
      message: `${target.name}님의 계정을 삭제했습니다.${detail}`,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      // 삭제 직전 대상이 사라진 동시성 — 트랜잭션 자동 롤백.
      return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
    }
    throw error;
  }
}
