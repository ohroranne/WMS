"use server";

import { promises as fs } from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { assertMonthOpen } from "@/lib/services/monthly-close-service";
import {
  ALLOWED_IMAGE_MIME,
  MAX_IMAGE_BYTES,
  getAbsolutePath,
  saveImage,
} from "@/lib/files";
import { parsePaidAtKst, toYearMonthKst } from "@/lib/domain/expense";
import { exceedsCommonBudget } from "@/lib/domain/common-budget";
import {
  ensureCurrentMonthCommonGrant,
  getCommonBudgetBalanceKrw,
} from "@/lib/services/common-budget-service";

export type CreateTeamDinnerExpenseState = {
  ok: boolean;
  message?: string;
  createdId?: string;
};

// 서버 경계 입력 검증 (클라이언트 검증만 믿지 않는다 — coding-standards).
// photo(File)·attendeeUserIds(다중 체크박스) 는 Zod 로 직접 다루지 않고 별도 분기로 검증.
const Input = z.object({
  amount: z
    .string()
    .trim()
    .min(1, "결제 금액을 입력하세요.")
    .regex(/^\d+$/, "결제 금액은 정수(원)만 입력하세요.")
    .transform((s) => Number.parseInt(s, 10))
    .refine((n) => n > 0, "결제 금액은 0보다 커야 합니다.")
    .refine(
      (n) => n <= 10_000_000,
      "결제 금액이 너무 큽니다(10,000,000원 이하).",
    ),
  paidAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "결제 일자는 YYYY-MM-DD 형식이어야 합니다."),
  merchant: z
    .string()
    .trim()
    .min(1, "매장을 입력하세요.")
    .max(100, "매장명은 100자 이내로 입력하세요."),
  dinnerRound: z
    .string()
    .trim()
    .min(1, "회식 회차를 입력하세요. (예: 6월 제1회 회식)")
    .max(100, "회식 회차는 100자 이내로 입력하세요."),
  memo: z
    .string()
    .trim()
    .max(500, "메모는 500자 이내로 입력하세요.")
    .optional(),
  externalAttendees: z
    .string()
    .trim()
    .max(500, "외부 참석자 입력은 500자 이내로 입력하세요.")
    .optional(),
});

// 외부 참석자 자유 텍스트 → 이름 배열. 콤마·줄바꿈으로 분리 후 trim·빈 값 제거.
function parseExternalAttendees(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function createTeamDinnerExpense(
  _prev: CreateTeamDinnerExpenseState,
  formData: FormData,
): Promise<CreateTeamDinnerExpenseState> {
  // 1) 권한 가드 — (shared) 그룹·미들웨어와 3중 방어. 역할 분기 없음(EMPLOYEE·ADMIN 공유).
  const user = await requireUser();

  // 2) 입력 추출·검증
  const externalRaw = formData.get("externalAttendees");
  const parsed = Input.safeParse({
    amount: formData.get("amount") ?? "",
    paidAt: formData.get("paidAt") ?? "",
    merchant: formData.get("merchant") ?? "",
    dinnerRound: formData.get("dinnerRound") ?? "",
    memo: formData.get("memo") ?? undefined,
    externalAttendees:
      typeof externalRaw === "string" && externalRaw.trim().length > 0
        ? externalRaw
        : undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { amount, paidAt, merchant, dinnerRound, memo, externalAttendees } =
    parsed.data;

  // 3) 참석자 추출 — 직원 체크(다중) + 외부 자유 입력. 합계 ≥ 1 검증(AC2, 규정 4.4조).
  const attendeeUserIds = formData
    .getAll("attendeeUserIds")
    .filter((v): v is string => typeof v === "string" && v.length > 0);
  const externalNames = parseExternalAttendees(externalAttendees);
  if (attendeeUserIds.length + externalNames.length === 0) {
    return {
      ok: false,
      message: "참석자를 1명 이상 선택하거나 입력해 주세요.",
    };
  }

  // 4) 사진 검증 — File 객체 별도 분기(필수, 규정 4.4조).
  const photo = formData.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return {
      ok: false,
      message: "회식 영수증 사진 1장을 첨부해야 합니다.",
    };
  }
  if (
    !ALLOWED_IMAGE_MIME.includes(
      photo.type as (typeof ALLOWED_IMAGE_MIME)[number],
    )
  ) {
    return { ok: false, message: "지원하지 않는 이미지 형식입니다." };
  }
  if (photo.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      message: "사진 용량은 10MB 이하만 업로드할 수 있습니다.",
    };
  }

  // 5) 결제 일자 KST 파싱 + 범위(2020-01-01 ~ 오늘 KST, 미래 차단) — 개인 패턴 답습.
  const parsedDate = parsePaidAtKst(paidAt);
  if (!parsedDate) {
    return { ok: false, message: "결제 일자가 올바르지 않습니다." };
  }
  const MIN_PAID_AT = new Date("2020-01-01T00:00:00+09:00");
  const todayKstYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const todayKstStart = new Date(`${todayKstYmd}T00:00:00+09:00`);
  const tomorrowKstStart = new Date(
    todayKstStart.getTime() + 24 * 60 * 60 * 1000,
  );
  if (parsedDate < MIN_PAID_AT || parsedDate >= tomorrowKstStart) {
    return {
      ok: false,
      message: "결제 일자는 2020년 1월 1일부터 오늘까지의 범위로 입력해 주세요.",
    };
  }

  // 6) yearMonth 계산 — 정산·마감의 단일 기준은 결제 일자다.
  const yearMonth = toYearMonthKst(parsedDate);

  // 7) 마감 월 차단 (Story 5.3) — 결제월이 CLOSED 면 등록 불가.
  try {
    await assertMonthOpen(yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 8) 직원 참석자 검증·이름 스냅샷 — ACTIVE 인원만 허용, 이름은 등록 시점 박제.
  let employeeAttendees: { userId: string; name: string }[] = [];
  if (attendeeUserIds.length > 0) {
    const found = await prisma.user.findMany({
      where: { id: { in: attendeeUserIds }, status: "ACTIVE" },
      select: { id: true, name: true },
    });
    // 조회 결과에 없는 id(비ACTIVE·존재X)가 섞이면 거부.
    if (found.length !== new Set(attendeeUserIds).size) {
      return {
        ok: false,
        message: "선택한 직원 정보를 확인할 수 없습니다.",
      };
    }
    employeeAttendees = found.map((u) => ({ userId: u.id, name: u.name }));
  }
  const attendeeRows: { userId: string | null; name: string }[] = [
    ...employeeAttendees,
    ...externalNames.map((name) => ({ userId: null, name })),
  ];

  // 9) 예산 산정·초과 경고 — 도메인 함수로만 판정(인라인 비교 금지).
  //    회식비는 현재 초과해도 차단하지 않는다(경고만). 단 2026-06-08 갱신 규정 4.5조가
  //    "가용 예산 범위를 초과할 수 없다"로 차단을 명문화함 → 이월(Story 3.4) 후
  //    차단(Story 3.5)으로 전환 예정. 옛 "대표 승인 별도 처리" 절차는 규정에서 삭제됨.
  //    인지: ensureCurrentMonthCommonGrant 의 둘째 인자에 결제일(parsedDate)을 넘기므로,
  //    과거 월로 소급 등록하면 그 과거 월 GRANT 를 현재 ACTIVE 인원 기준으로 생성한다
  //    — MVP 허용 엣지 케이스. 정밀 보정은 Story 3.4 이월·소멸 도착 시 재검토.
  await ensureCurrentMonthCommonGrant("TEAM_DINNER", parsedDate);
  const balance = await getCommonBudgetBalanceKrw("TEAM_DINNER", yearMonth);
  const over = exceedsCommonBudget(balance, amount);

  // 10) 사진 디스크 저장은 트랜잭션 밖에서 먼저. DB 락을 짧게 유지.
  let stored;
  try {
    stored = await saveImage(photo, { yearMonth });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "사진 저장 중 오류가 발생했습니다.";
    return { ok: false, message };
  }

  // 11) DB 트랜잭션 — Expense + Attachment + ExpenseAttendee[] + CommonBudgetLedger(SPEND).
  //     개인 간식비와 달리 음수 잔액 차단(트랜잭션 내부 throw)을 두지 않는다 — 초과 허용(규정 4.5).
  try {
    const created = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          payerId: user.id,
          category: "TEAM_DINNER",
          amount,
          paidAt: parsedDate,
          merchant,
          items: null,
          memo: memo ?? null,
          dinnerRound,
          yearMonth,
        },
      });
      await tx.attachment.create({
        data: {
          expenseId: expense.id,
          type: "RECEIPT",
          filePath: stored.filePath,
          originalName: stored.originalName,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        },
      });
      await tx.expenseAttendee.createMany({
        data: attendeeRows.map((a) => ({
          expenseId: expense.id,
          userId: a.userId,
          name: a.name,
        })),
      });
      await tx.commonBudgetLedger.create({
        data: {
          category: "TEAM_DINNER",
          yearMonth,
          type: "SPEND",
          amount: -amount,
          relatedExpenseId: expense.id,
          memo: dinnerRound,
        },
      });
      return expense;
    });

    revalidatePath("/expenses/team-dinner");
    revalidatePath("/common-budget");
    return {
      ok: true,
      message: over
        ? `회식비가 등록되었습니다. 다만 가용 예산(${balance.toLocaleString(
            "ko-KR",
          )}원)을 초과해 등록되었습니다.`
        : "회식비가 등록되었습니다.",
      createdId: created.id,
    };
  } catch (error) {
    // 12) 보상 처리 — 트랜잭션 실패 시 디스크 사진은 고아 파일. best-effort 삭제.
    //     회식비는 잔액 race throw 가 없으므로 분기 단순(일반 오류 안내만).
    console.error("[createTeamDinnerExpense] 트랜잭션 실패:", error);
    try {
      await fs.unlink(getAbsolutePath(stored.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
    return {
      ok: false,
      message: "등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}
