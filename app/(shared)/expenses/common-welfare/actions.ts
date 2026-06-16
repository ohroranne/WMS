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

export type CreateCommonWelfareExpenseState = {
  ok: boolean;
  message?: string;
  createdId?: string;
};

// 서버 경계 입력 검증 (클라이언트 검증만 믿지 않는다 — coding-standards).
// photo(File) 은 Zod 로 직접 다루지 않고 별도 분기로 검증.
// 회식비와 달리 참석자·회차(dinnerRound·externalAttendees) 필드가 없고, 품목(items) 이 필수다.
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
  items: z
    .string()
    .trim()
    .min(1, "품목을 입력하세요.")
    .max(200, "품목은 200자 이내로 입력하세요."),
  memo: z
    .string()
    .trim()
    .max(500, "메모는 500자 이내로 입력하세요.")
    .optional(),
});

export async function createCommonWelfareExpense(
  _prev: CreateCommonWelfareExpenseState,
  formData: FormData,
): Promise<CreateCommonWelfareExpenseState> {
  // 1) 권한 가드 — (shared) 그룹·미들웨어와 3중 방어. 역할 분기 없음(EMPLOYEE·ADMIN 공유).
  const user = await requireUser();

  // 2) 입력 추출·검증
  const parsed = Input.safeParse({
    amount: formData.get("amount") ?? "",
    paidAt: formData.get("paidAt") ?? "",
    merchant: formData.get("merchant") ?? "",
    items: formData.get("items") ?? "",
    memo: formData.get("memo") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { amount, paidAt, merchant, items, memo } = parsed.data;

  // 3) 사진 검증 — File 객체 별도 분기(필수, 규정 5.1조). 공용비는 참석자 검증이 없다.
  const photo = formData.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return {
      ok: false,
      message: "영수증 사진 1장을 첨부해야 합니다.",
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

  // 4) 결제 일자 KST 파싱 + 범위(2020-01-01 ~ 오늘 KST, 미래 차단) — 회식비 패턴 답습.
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

  // 5) yearMonth 계산 — 정산·마감의 단일 기준은 결제 일자다.
  const yearMonth = toYearMonthKst(parsedDate);

  // 6) 마감 월 차단 (Story 5.3) — 결제월이 CLOSED 면 등록 불가.
  try {
    await assertMonthOpen(yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 7) 예산 산정·초과 경고 — 도메인 함수로만 판정(인라인 비교 금지).
  //    공용비는 초과해도 차단하지 않는다(경고만, 공동 예산). 회식비와 달리 규정 5.1조엔
  //    "대표 승인 별도 처리" 절차가 없으므로 안내 문구를 중립적으로 표현한다.
  //    인지: ensureCurrentMonthCommonGrant 의 둘째 인자에 결제일(parsedDate)을 넘기므로,
  //    과거 월로 소급 등록하면 그 과거 월 GRANT 를 현재 ACTIVE 인원 기준으로 생성한다
  //    — MVP 허용 엣지 케이스(회식비와 동일). 정밀 보정은 Story 3.4 도착 시 재검토.
  await ensureCurrentMonthCommonGrant("COMMON_WELFARE", parsedDate);
  const balance = await getCommonBudgetBalanceKrw("COMMON_WELFARE", yearMonth);
  const over = exceedsCommonBudget(balance, amount);

  // 8) 사진 디스크 저장은 트랜잭션 밖에서 먼저. DB 락을 짧게 유지.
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

  // 9) DB 트랜잭션 — Expense + Attachment + CommonBudgetLedger(SPEND) 3테이블.
  //    회식비의 ExpenseAttendee.createMany 단계가 없다(공용비는 참석자 미사용).
  //    개인 간식비와 달리 음수 잔액 차단(트랜잭션 내부 throw)을 두지 않는다 — 초과 허용(경고만).
  try {
    const created = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          payerId: user.id,
          category: "COMMON_WELFARE",
          amount,
          paidAt: parsedDate,
          merchant,
          items,
          memo: memo ?? null,
          dinnerRound: null,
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
      await tx.commonBudgetLedger.create({
        data: {
          category: "COMMON_WELFARE",
          yearMonth,
          type: "SPEND",
          amount: -amount,
          relatedExpenseId: expense.id,
          memo: items,
        },
      });
      return expense;
    });

    revalidatePath("/expenses/common-welfare");
    revalidatePath("/common-budget");
    return {
      ok: true,
      message: over
        ? `공용 복지비가 등록되었습니다. 다만 가용 예산(${balance.toLocaleString(
            "ko-KR",
          )}원)을 초과해 등록되었습니다.`
        : "공용 복지비가 등록되었습니다.",
      createdId: created.id,
    };
  } catch (error) {
    // 10) 보상 처리 — 트랜잭션 실패 시 디스크 사진은 고아 파일. best-effort 삭제.
    console.error("[createCommonWelfareExpense] 트랜잭션 실패:", error);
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
