"use server";

import { promises as fs } from "node:fs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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
import {
  computePersonalBalance,
  computeRefundableAmount,
  exceedsBalance,
} from "@/lib/domain/personal-snack";

export type CreatePersonalExpenseState = {
  ok: boolean;
  message?: string;
  createdId?: string;
};

// 서버 경계 입력 검증 (클라이언트 검증만 믿지 않는다).
// photo 는 File 객체라 Zod 로 직접 다루지 않고 별도 분기로 검증한다.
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
    .min(1, "매장·품목을 입력하세요.")
    .max(100, "매장명은 100자 이내로 입력하세요."),
  memo: z
    .string()
    .trim()
    .max(500, "메모는 500자 이내로 입력하세요.")
    .optional(),
});

export async function createPersonalExpense(
  _prev: CreatePersonalExpenseState,
  formData: FormData,
): Promise<CreatePersonalExpenseState> {
  // 1) 권한 가드 — 본인 잔액에 기록되므로 사원/관리자 구분 없이 requireUser 로 충분.
  const user = await requireUser();

  // 2) 입력 추출
  const parsed = Input.safeParse({
    amount: formData.get("amount") ?? "",
    paidAt: formData.get("paidAt") ?? "",
    merchant: formData.get("merchant") ?? "",
    memo: formData.get("memo") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { amount, paidAt, merchant, memo } = parsed.data;

  // 3) 사진 검증 — File 객체 별도 분기.
  const photo = formData.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return {
      ok: false,
      message: "영수증과 구매 물품을 함께 찍은 사진 1장을 첨부해야 합니다.",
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

  // 4) 결제 일자 KST 파싱
  const parsedDate = parsePaidAtKst(paidAt);
  if (!parsedDate) {
    return { ok: false, message: "결제 일자가 올바르지 않습니다." };
  }
  // 브라우저가 무효 입력(0000-00-00 등)을 0001-01-01 로 자동 보정하는 케이스를 차단.
  // 결제는 과거 또는 오늘까지만 가능하고, 회사 운영 범위(2020~)를 벗어난 연도는 거부.
  const MIN_PAID_AT = new Date("2020-01-01T00:00:00+09:00");
  const tomorrowKstStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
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

  // 7) 사진 디스크 저장은 트랜잭션 밖에서 먼저. DB 락을 짧게 유지.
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

  // 7.5) 잔액 사전 검증 (사진 저장 후·트랜잭션 진입 전) — Story 2.2 AC5.
  // 클라이언트 검증을 우회한 강제 제출도 여기서 차단. 사진은 best-effort 정리.
  const preEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const { balanceKrw: preBalance } = computePersonalBalance(preEntries);
  if (exceedsBalance(preBalance, amount)) {
    try {
      await fs.unlink(getAbsolutePath(stored.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
    return {
      ok: false,
      message: `가용 잔액(${preBalance.toLocaleString("ko-KR")}원) 을 초과합니다.`,
    };
  }

  // 8) DB 트랜잭션 — Expense + Attachment + PersonalLedger 한 번에.
  //    트랜잭션 내부에서 잔액을 한 번 더 합산해 음수면 throw → 자동 롤백(race 보호).
  try {
    const created = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          payerId: user.id,
          category: "PERSONAL_SNACK",
          amount,
          paidAt: parsedDate,
          merchant,
          items: null,
          memo: memo ?? null,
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
      await tx.personalLedger.create({
        data: {
          userId: user.id,
          yearMonth,
          type: "SPEND",
          amount: -amount,
          relatedExpenseId: expense.id,
          memo: null,
        },
      });

      // 동시성 경쟁 보호 — 같은 yearMonth ledger 합이 음수면 다른 등록이 먼저 들어와 잔액을 깎은 것.
      const postEntries = await tx.personalLedger.findMany({
        where: { userId: user.id, yearMonth },
        select: { type: true, amount: true },
      });
      const { balanceKrw: postBalance } = computePersonalBalance(postEntries);
      if (postBalance < 0) {
        throw new Error("INSUFFICIENT_BALANCE_RACE");
      }

      return expense;
    });

    revalidatePath("/expenses/personal/new");
    revalidatePath("/expenses/personal");
    return {
      ok: true,
      message: "사용 내역이 등록되었습니다.",
      createdId: created.id,
    };
  } catch (error) {
    // 9) 보상 처리 — 트랜잭션 실패 시 디스크 사진은 고아 파일. best-effort 삭제.
    //    잔액 race 와 일반 오류를 분기해 사용자에게 정확한 안내를 한다.
    console.error("[createPersonalExpense] 트랜잭션 실패:", error);
    try {
      await fs.unlink(getAbsolutePath(stored.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
    const isBalanceRace =
      error instanceof Error && error.message === "INSUFFICIENT_BALANCE_RACE";
    return {
      ok: false,
      message: isBalanceRace
        ? "잔액이 부족합니다. 다시 시도해 주세요."
        : "등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// ─── Story 2.6: 개인 간식비 환불·결제 취소 등록 ────────────────────────
// 원 결제(ACTIVE) → REFUNDED 전이 + PersonalLedger REFUND(+) 행 INSERT 를
// 하나의 트랜잭션으로 묶어 잔액을 복원한다. yearMonth 는 원 결제 yearMonth
// 그대로 — 같은 달 SPEND(−) 와 REFUND(+) 가 한 원장 안에서 상쇄되어
// 정산·이월·소멸 계산이 정합성 있게 동작.

export type RegisterPersonalRefundState = {
  ok: boolean;
  message?: string;
  refundedExpenseId?: string;
};

// Server Action 경계 입력 검증. photo 는 File 객체라 별도 분기로 검증.
const RefundInput = z.object({
  expenseId: z.string().trim().min(1, "원 결제 식별자가 필요합니다."),
  refundAmount: z
    .string()
    .trim()
    .min(1, "환불 금액을 입력하세요.")
    .regex(/^\d+$/, "환불 금액은 정수(원)만 입력하세요.")
    .transform((s) => Number.parseInt(s, 10))
    .refine((n) => n > 0, "환불 금액은 0보다 커야 합니다."),
  refundedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "환불 일자는 YYYY-MM-DD 형식이어야 합니다."),
  reason: z
    .string()
    .trim()
    .max(500, "환불 사유는 500자 이내로 입력하세요.")
    .optional(),
});

export async function registerPersonalRefund(
  _prev: RegisterPersonalRefundState,
  formData: FormData,
): Promise<RegisterPersonalRefundState> {
  // 1) 권한 가드
  const user = await requireUser();

  // 2) Zod 입력 검증 (서버 경계 재검증).
  const reasonRaw = formData.get("reason");
  const parsed = RefundInput.safeParse({
    expenseId: formData.get("expenseId") ?? "",
    refundAmount: formData.get("refundAmount") ?? "",
    refundedAt: formData.get("refundedAt") ?? "",
    reason:
      typeof reasonRaw === "string" && reasonRaw.trim().length > 0
        ? reasonRaw
        : undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { expenseId, refundAmount, refundedAt, reason } = parsed.data;

  // 3) 원 결제 조회
  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: {
      id: true,
      payerId: true,
      category: true,
      status: true,
      amount: true,
      yearMonth: true,
      paidAt: true,
      merchant: true,
    },
  });

  // 4) 4종 가드 — 결제 존재 · 본인 · PERSONAL_SNACK · ACTIVE
  if (!expense) {
    return { ok: false, message: "원 결제를 찾을 수 없습니다." };
  }
  if (expense.payerId !== user.id) {
    return { ok: false, message: "본인이 등록한 결제만 환불할 수 있습니다." };
  }
  if (expense.category !== "PERSONAL_SNACK") {
    return { ok: false, message: "개인 간식비 결제만 환불할 수 있습니다." };
  }
  if (expense.status !== "ACTIVE") {
    return { ok: false, message: "이미 환불된 결제입니다." };
  }

  // 5) 도메인 함수로 환불 금액 검증 (인라인 검증 금지 — coding-standards)
  const refundable = computeRefundableAmount({
    originalAmount: expense.amount,
    refundAmount,
  });
  if (!refundable.ok) {
    return { ok: false, message: refundable.reason };
  }

  // 6) 환불 일자 KST 파싱 + 범위(원 결제일 이상 · 오늘 KST 이하 — 미래 차단)
  const parsedRefundedAt = parsePaidAtKst(refundedAt);
  if (!parsedRefundedAt) {
    return { ok: false, message: "환불 일자가 올바르지 않습니다." };
  }
  const MIN_PAID_AT = new Date("2020-01-01T00:00:00+09:00");
  // "내일 KST 00:00" 을 명시적으로 계산. Date.now()+24h 는 시간대·시각 빈틈으로
  // "딱 내일" 일자(KST 00:00) 가 통과해 버리는 결함이 있었음.
  const todayKstYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const todayKstStart = new Date(`${todayKstYmd}T00:00:00+09:00`);
  const tomorrowKstStart = new Date(todayKstStart.getTime() + 24 * 60 * 60 * 1000);
  if (parsedRefundedAt < MIN_PAID_AT || parsedRefundedAt >= tomorrowKstStart) {
    return {
      ok: false,
      message: "환불 일자는 2020년 1월 1일부터 오늘까지의 범위로 입력해 주세요.",
    };
  }
  if (parsedRefundedAt < expense.paidAt) {
    return {
      ok: false,
      message: "환불 일자는 원 결제일 이후여야 합니다.",
    };
  }

  // 7) (선택) 사진 검증 — 미첨부면 skip
  const photo = formData.get("photo");
  let photoFile: File | null = null;
  if (photo instanceof File && photo.size > 0) {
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
    photoFile = photo;
  }

  // 8) 마감 월 차단 (Story 5.3) — 원 결제월이 CLOSED 면 환불 등록 불가.
  try {
    await assertMonthOpen(expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 9) 사진 디스크 저장은 트랜잭션 밖에서 — 원 결제 yearMonth 폴더에 저장
  let stored: Awaited<ReturnType<typeof saveImage>> | null = null;
  if (photoFile) {
    try {
      stored = await saveImage(photoFile, { yearMonth: expense.yearMonth });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "사진 저장 중 오류가 발생했습니다.";
      return { ok: false, message };
    }
  }

  // 10) DB 트랜잭션 — Expense.status 갱신 + PersonalLedger REFUND + (선택) Attachment
  let transactionOk = false;
  try {
    await prisma.$transaction(async (tx) => {
      // (i) race 보호 — status="ACTIVE" 조건으로 updateMany, affected.count===0 이면 throw
      const updated = await tx.expense.updateMany({
        where: { id: expense.id, status: "ACTIVE" },
        data: { status: "REFUNDED" },
      });
      if (updated.count === 0) {
        throw new Error("REFUND_RACE");
      }

      // (ii) PersonalLedger REFUND(+) — yearMonth 는 원 결제 yearMonth!
      await tx.personalLedger.create({
        data: {
          userId: user.id,
          yearMonth: expense.yearMonth,
          type: "REFUND",
          amount: refundAmount,
          relatedExpenseId: expense.id,
          memo: `환불일 ${refundedAt}${reason ? ": " + reason : ""}`,
        },
      });

      // (iii) (선택) 환불 영수증 첨부 — type 은 RECEIPT 유지
      if (stored) {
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
      }
    });

    // 11) 화면 갱신 트리거 — 잔액 카드·게이지·소멸 예정액·최근 5건 모두 자연 반영
    revalidatePath("/expenses/personal");
    revalidatePath("/dashboard");
    transactionOk = true;
  } catch (error) {
    // redirect() 가 throw 하는 NEXT_REDIRECT 는 여기로 올 일이 없지만(아래 try/catch 바깥에서 호출)
    // 방어적으로 분기해 정상 흐름을 보호한다.
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }
    console.error("[registerPersonalRefund] 트랜잭션 실패:", error);
    // 12) 보상 처리 — 디스크에 남은 고아 사진 best-effort 삭제
    if (stored) {
      try {
        await fs.unlink(getAbsolutePath(stored.filePath));
      } catch {
        /* 정리 실패는 무시 */
      }
    }
    const isRefundRace =
      error instanceof Error && error.message === "REFUND_RACE";
    return {
      ok: false,
      message: isRefundRace
        ? "이미 환불된 결제입니다."
        : "환불 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }

  // 13) 성공 시 try/catch 바깥에서 redirect — NEXT_REDIRECT 정상 전파
  if (transactionOk) {
    redirect("/expenses/personal");
  }
  // 도달 불가 — 타입 만족용
  return { ok: false, message: "환불 등록에 실패했습니다." };
}
