"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import {
  computePersonalBalance,
  exceedsBalance,
} from "@/lib/domain/personal-snack";
import {
  PURCHASE_MAX_AMOUNT_KRW,
  PURCHASE_MAX_QUANTITY,
  isCancellablePurchase,
  type PurchaseRequestStatus,
} from "@/lib/domain/purchase-request";

// ─── Story 4.1: 온라인 구매 신청 — 잔액 사전 체크·예약(RESERVE)·취소 복원 ──
// 신청 = PurchaseRequest 생성 + PersonalLedger RESERVE(−) 를 한 트랜잭션으로 기록.
// 예약은 별도 테이블/잔액 컬럼 없이 RESERVE(−) 원장 1행으로 표현 → computePersonalBalance
// 가 이미 모든 LedgerType 을 합산하므로 대시보드·등록 사전체크·다른 신청이 자동으로
// 차감된 가용 잔액을 본다(AC3). race 보호·트랜잭션은 개인 간식비 등록/환불 패턴 답습.

export type CreatePurchaseRequestState = {
  ok: boolean;
  message?: string;
  createdId?: string;
};

export type CancelPurchaseRequestState = {
  ok: boolean;
  message?: string;
};

// 서버 경계 입력 검증 (클라이언트 검증만 믿지 않는다).
const CreateInput = z.object({
  itemUrl: z
    .string()
    .trim()
    .min(1, "품목 링크를 입력하세요.")
    .max(2000, "품목 링크는 2000자 이내로 입력하세요.")
    .regex(/^https?:\/\/.+/i, "품목 링크는 http(s):// 로 시작하는 주소여야 합니다."),
  quantity: z
    .string()
    .trim()
    .min(1, "수량을 입력하세요.")
    .regex(/^\d+$/, "수량은 정수만 입력하세요.")
    .transform((s) => Number.parseInt(s, 10))
    .refine((n) => n >= 1, "수량은 1개 이상이어야 합니다.")
    .refine(
      (n) => n <= PURCHASE_MAX_QUANTITY,
      `수량이 너무 큽니다(${PURCHASE_MAX_QUANTITY.toLocaleString("ko-KR")}개 이하).`,
    ),
  estimatedAmount: z
    .string()
    .trim()
    .min(1, "예상 결제 금액을 입력하세요.")
    .regex(/^\d+$/, "예상 결제 금액은 정수(원)만 입력하세요.")
    .transform((s) => Number.parseInt(s, 10))
    .refine((n) => n > 0, "예상 결제 금액은 0보다 커야 합니다.")
    .refine(
      (n) => n <= PURCHASE_MAX_AMOUNT_KRW,
      `예상 결제 금액이 너무 큽니다(${PURCHASE_MAX_AMOUNT_KRW.toLocaleString("ko-KR")}원 이하).`,
    ),
});

export async function createPurchaseRequest(
  _prev: CreatePurchaseRequestState,
  formData: FormData,
): Promise<CreatePurchaseRequestState> {
  // 1) 권한 가드 — 본인 잔액에 예약되므로 requireUser 로 충분.
  const user = await requireUser();

  // 2) Zod 입력 검증 (서버 경계 재검증).
  const parsed = CreateInput.safeParse({
    itemUrl: formData.get("itemUrl") ?? "",
    quantity: formData.get("quantity") ?? "",
    estimatedAmount: formData.get("estimatedAmount") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { itemUrl, quantity, estimatedAmount } = parsed.data;

  // 3) yearMonth — 신청 시점 KST 월.
  const yearMonth = toYearMonthKst(new Date());

  // 4) 사전 잔액 체크(AC2) — balanceKrw 는 기존 예약을 이미 차감한 값이라 다중 신청도 누적 반영(AC3).
  const preEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const { balanceKrw: preBalance } = computePersonalBalance(preEntries);
  if (exceedsBalance(preBalance, estimatedAmount)) {
    return {
      ok: false,
      message: `가용 잔액(${preBalance.toLocaleString("ko-KR")}원) 을 초과합니다.`,
    };
  }

  // 5) 트랜잭션(AC6·8) — PurchaseRequest + PersonalLedger RESERVE 를 원자적으로 기록.
  //    트랜잭션 내부에서 잔액을 재합산해 음수면 throw → 자동 롤백(race 보호).
  try {
    const created = await prisma.$transaction(async (tx) => {
      const pr = await tx.purchaseRequest.create({
        data: {
          requesterId: user.id,
          itemUrl,
          quantity,
          estimatedAmount,
          reservedAmount: estimatedAmount, // 예약액 = 예상금액 (1:1)
          status: "REQUESTED",
        },
      });
      await tx.personalLedger.create({
        data: {
          userId: user.id,
          yearMonth,
          type: "RESERVE",
          amount: -estimatedAmount, // 음수
          relatedRequestId: pr.id,
          memo: `온라인 구매 신청 예약(${estimatedAmount.toLocaleString("ko-KR")}원)`,
        },
      });
      // race 보호 — 같은 yearMonth 합이 음수면 다른 결제가 먼저 잔액을 깎은 것.
      const post = await tx.personalLedger.findMany({
        where: { userId: user.id, yearMonth },
        select: { type: true, amount: true },
      });
      if (computePersonalBalance(post).balanceKrw < 0) {
        throw new Error("INSUFFICIENT_BALANCE_RACE");
      }
      return pr;
    });

    revalidatePath("/purchases");
    revalidatePath("/dashboard");
    revalidatePath("/expenses/personal");
    return {
      ok: true,
      message: "구매 신청이 접수되었습니다.",
      createdId: created.id,
    };
  } catch (error) {
    console.error("[createPurchaseRequest] 트랜잭션 실패:", error);
    const isBalanceRace =
      error instanceof Error && error.message === "INSUFFICIENT_BALANCE_RACE";
    return {
      ok: false,
      message: isBalanceRace
        ? "잔액이 부족합니다. 다시 시도해 주세요."
        : "신청에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

const CancelInput = z.object({
  requestId: z.string().trim().min(1, "신청 식별자가 필요합니다."),
});

export async function cancelPurchaseRequest(
  _prev: CancelPurchaseRequestState,
  formData: FormData,
): Promise<CancelPurchaseRequestState> {
  // 1) 권한 가드.
  const user = await requireUser();

  // 2) Zod 입력 검증.
  const parsed = CancelInput.safeParse({
    requestId: formData.get("requestId") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { requestId } = parsed.data;

  // 3) 신청 조회 + 가드(존재·본인·취소 가능 상태).
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    select: { id: true, requesterId: true, status: true, reservedAmount: true },
  });
  if (!request) {
    return { ok: false, message: "신청을 찾을 수 없습니다." };
  }
  if (request.requesterId !== user.id) {
    return { ok: false, message: "본인 신청만 취소할 수 있습니다." };
  }
  if (!isCancellablePurchase(request.status as PurchaseRequestStatus)) {
    return { ok: false, message: "이미 처리 중이거나 취소할 수 없는 신청입니다." };
  }

  // 4) 원 RESERVE 행 조회 — 복원 yearMonth·금액의 단일 진실.
  const reserveRow = await prisma.personalLedger.findFirst({
    where: { relatedRequestId: requestId, type: "RESERVE" },
    select: { yearMonth: true, amount: true },
  });
  if (!reserveRow) {
    console.error(
      "[cancelPurchaseRequest] 정합성 오류 — RESERVE 행 없음:",
      requestId,
    );
    return {
      ok: false,
      message: "예약 내역을 찾을 수 없어 취소할 수 없습니다. 관리자에게 문의하세요.",
    };
  }

  // 5) 트랜잭션 — 상태 전이(race 가드) + RESERVE_RELEASE 보상 기록.
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.purchaseRequest.updateMany({
        where: { id: requestId, status: "REQUESTED" }, // race 보호
        data: { status: "CANCELLED" },
      });
      if (updated.count === 0) {
        throw new Error("CANCEL_RACE");
      }
      await tx.personalLedger.create({
        data: {
          userId: user.id,
          yearMonth: reserveRow.yearMonth, // 원 RESERVE 와 같은 달!
          type: "RESERVE_RELEASE",
          amount: -reserveRow.amount, // 음수의 반대 → 양수 복원
          relatedRequestId: requestId,
          memo: "구매 신청 취소 — 예약 잔액 복원",
        },
      });
    });

    revalidatePath("/purchases");
    revalidatePath("/dashboard");
    revalidatePath("/expenses/personal");
    return {
      ok: true,
      message: "신청을 취소했습니다. 예약 잔액이 복원되었습니다.",
    };
  } catch (error) {
    console.error("[cancelPurchaseRequest] 트랜잭션 실패:", error);
    const isCancelRace =
      error instanceof Error && error.message === "CANCEL_RACE";
    return {
      ok: false,
      message: isCancelRace
        ? "이미 취소되었거나 처리 중인 신청입니다."
        : "취소에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}
