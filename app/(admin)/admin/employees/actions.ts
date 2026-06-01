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
} from "@/lib/domain/employee-guard";
import { generateTempPassword } from "@/lib/domain/password";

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

  // 8) 사용자 생성 (mustChangePassword 기본 true — 최초 로그인 시 변경 강제)
  try {
    const created = await prisma.user.create({
      data: {
        email: normalizedEmail,
        name,
        hashedPassword,
        role: role as Role,
        hireDate: hireDateTime,
        // mustChangePassword/status 는 스키마 기본값(true/ACTIVE) 사용
      },
      select: { name: true, email: true },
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

  // 7) 업데이트
  try {
    await prisma.user.update({
      where: { id: userId },
      data: {
        name,
        hireDate: hireDateTime,
        role,
        status,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      // update 시점에 대상이 사라진 경우(매우 드문 동시성)
      return { ok: false, message: "대상 직원을 찾을 수 없습니다." };
    }
    throw error;
  }

  // 8) 목록 즉시 갱신
  revalidatePath("/admin/employees");

  return { ok: true, message: "직원 정보가 수정되었습니다." };
}
