"use server";

import { promises as fs } from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { assertMonthOpen } from "@/lib/services/monthly-close-service";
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
import { saveImage, getAbsolutePath, type StoredFile } from "@/lib/files";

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
  itemName: z
    .string()
    .trim()
    .min(1, "품목명을 입력하세요.")
    .max(200, "품목명은 200자 이내로 입력하세요."),
  itemUrl: z
    .string()
    .trim()
    .min(1, "구매 링크를 입력하세요.")
    .max(2000, "구매 링크는 2000자 이내로 입력하세요.")
    .regex(/^https?:\/\/.+/i, "구매 링크는 http(s):// 로 시작하는 주소여야 합니다."),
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
    itemName: formData.get("itemName") ?? "",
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
  const { itemName, itemUrl, quantity, estimatedAmount } = parsed.data;

  // 3) yearMonth — 신청 시점 KST 월.
  const yearMonth = toYearMonthKst(new Date());

  // 3.5) 마감 월 차단 (Story 5.3) — 예약(RESERVE)이 기록될 현재 월이 CLOSED 면 신청 불가.
  try {
    await assertMonthOpen(yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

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
          itemName,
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

// ─── Story 4.3: 수령 확인 — 묶음 수령 + 물품 실물 사진(필수) + 보관 책임 확인 ──
// 결제완료(PURCHASED) 신청을 신청자 본인이 RECEIVED 로 전이. 같이 배송된 여러 신청을
// 한 번에 선택해 모아 찍은 공용 사진(1장+)을 올리면 선택한 모든 신청에 같은 사진이
// PRODUCT 첨부로 연결된다(D3). 잔액은 건드리지 않는다(이미 4.2 SPEND 확정 차감 — D5).
// 사진 저장은 트랜잭션 밖(락 최소화), 실패 시 cleanupStored 보상(4.2 동형).

export type ConfirmReceiptState = {
  ok: boolean;
  message?: string;
};

// 저장된 물품 사진 best-effort 정리(트랜잭션 실패 시 고아 파일 방지 — 4.2 payPurchaseBatch 동형).
async function cleanupStored(stored: readonly StoredFile[]): Promise<void> {
  for (const s of stored) {
    try {
      await fs.unlink(getAbsolutePath(s.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
  }
}

const ReceiptInput = z.object({
  requestIds: z
    .array(z.string().trim().min(1))
    .min(1, "수령 확인할 신청을 1건 이상 선택해 주세요."),
  // 수령·보관 책임 확인 — 체크 없으면 수령 확인 불가(D4 운영 안내).
  acknowledged: z.literal(true, {
    errorMap: () => ({ message: "수령·보관 책임 확인에 동의해 주세요." }),
  }),
});

export async function confirmPurchaseReceipt(
  _prev: ConfirmReceiptState,
  formData: FormData,
): Promise<ConfirmReceiptState> {
  // 1) 권한 가드 — 본인 신청만(상태·본인은 5에서 where 로 동시 확인).
  const user = await requireUser();

  // 2) requestIds JSON 파싱 → 중복 제거(같은 id 중복 시 5의 개수 일치 가드 오판 방지) → Zod.
  let idsRaw: unknown;
  try {
    idsRaw = JSON.parse(String(formData.get("requestIds") ?? "[]"));
  } catch {
    return { ok: false, message: "신청 목록 형식이 올바르지 않습니다." };
  }
  const ackRaw = String(formData.get("acknowledged") ?? "");
  const parsed = ReceiptInput.safeParse({
    requestIds: Array.isArray(idsRaw)
      ? [...new Set(idsRaw.map((v) => String(v)))]
      : idsRaw,
    acknowledged: ackRaw === "on" || ackRaw === "true",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { requestIds } = parsed.data;

  // 3) 물품 실물 사진(필수, D3) — File 이며 내용이 있는 것만. 0장이면 거부(1장+ 허용 — 묶음 공용 사진).
  const photos = formData
    .getAll("product")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (photos.length === 0) {
    return {
      ok: false,
      message: "구매한 물품 실물 사진을 최소 1장 첨부해 주세요.",
    };
  }

  // 4) 시각·월(KST) — 사진 저장 경로·receivedAt 의 단일 기준.
  const now = new Date();
  const yearMonth = toYearMonthKst(now);

  // 마감 월 가드 없음 — 의도적 예외(Story 5.3 AC3). 수령 확인(PURCHASED→RECEIVED)은
  // 잔액(금액)을 바꾸지 않고 물품 사진 증빙만 보강하므로 마감 후에도 허용한다.

  // 5) 대상 신청 검증 — 본인·결제완료(PURCHASED)인지 where 로 한 번에(권한·상태·race 동시 가드).
  const targets = await prisma.purchaseRequest.findMany({
    where: { id: { in: requestIds }, requesterId: user.id, status: "PURCHASED" },
    select: { id: true },
  });
  if (targets.length !== requestIds.length) {
    return {
      ok: false,
      message:
        "본인의 결제 완료 신청만 수령 확인할 수 있습니다. 새로고침 후 다시 시도해 주세요.",
    };
  }

  // 6) 사진 저장(트랜잭션 밖, AC8) — DB 락 시간 최소화. 실패 시 저장분 정리.
  const stored: StoredFile[] = [];
  try {
    for (const photo of photos) {
      stored.push(await saveImage(photo, { yearMonth }));
    }
  } catch (error) {
    await cleanupStored(stored);
    const message =
      error instanceof Error
        ? error.message
        : "물품 사진 저장 중 오류가 발생했습니다.";
    return { ok: false, message };
  }

  // 7) 트랜잭션(AC6) — 신청별 상태 전이(race 가드) + 신청×사진마다 PRODUCT 첨부.
  //    한 신청이라도 count===0(이미 수령확인·취소·반품)이면 throw → 전체 롤백(부분 수령·고아 사진 방지).
  try {
    await prisma.$transaction(async (tx) => {
      for (const id of requestIds) {
        const moved = await tx.purchaseRequest.updateMany({
          where: { id, status: "PURCHASED" }, // race 가드(본인은 5에서 확인)
          data: { status: "RECEIVED", receivedAt: now },
        });
        if (moved.count === 0) throw new Error("RECEIVE_RACE");
        for (const s of stored) {
          await tx.attachment.create({
            data: {
              requestId: id,
              expenseId: null,
              batchId: null,
              type: "PRODUCT",
              filePath: s.filePath,
              originalName: s.originalName,
              mimeType: s.mimeType,
              sizeBytes: s.sizeBytes,
            },
          });
        }
      }
    });

    revalidatePath("/purchases");
    return { ok: true, message: "수령을 확인했습니다." };
  } catch (error) {
    // 보상 — 트랜잭션 실패 시 저장된 사진은 고아 파일. best-effort 삭제.
    await cleanupStored(stored);
    console.error("[confirmPurchaseReceipt] 트랜잭션 실패:", error);
    const isRace =
      error instanceof Error && error.message === "RECEIVE_RACE";
    return {
      ok: false,
      message: isRace
        ? "이미 수령 확인되었거나 처리할 수 없는 신청이 포함되어 있습니다. 새로고침 후 다시 시도해 주세요."
        : "수령 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// ─── Story 4.4: 반품 요청(경로 A) — 신청자가 본인 결제완료·수령확인 건에 반품 요청 ──
// 상태만 PURCHASED|RECEIVED → RETURN_REQUESTED 로 전이(관리자 확정 대기). 잔액 무변동
// (복원은 오직 관리자 확정 시점 — D1). 사유 메모 필수, 증빙 사진은 선택(0장 허용 — D4).
// 사진 저장은 트랜잭션 밖, 실패 시 cleanupStored 보상(4.3 동형). 본인·상태는 where 동시 가드.

export type RequestReturnState = {
  ok: boolean;
  message?: string;
};

const ReturnRequestInput = z.object({
  requestId: z.string().trim().min(1, "신청 식별자가 필요합니다."),
  reason: z
    .string()
    .trim()
    .min(1, "반품 사유를 입력해 주세요.")
    .max(500, "반품 사유는 500자 이내로 입력해 주세요."),
});

export async function requestPurchaseReturn(
  _prev: RequestReturnState,
  formData: FormData,
): Promise<RequestReturnState> {
  // 1) 권한 가드 — 본인 신청만(상태·본인은 4에서 where 로 동시 확인).
  const user = await requireUser();

  // 2) Zod 입력 검증(사유 필수). 사진은 선택 — 별도 처리.
  const parsed = ReturnRequestInput.safeParse({
    requestId: formData.get("requestId") ?? "",
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { requestId, reason } = parsed.data;

  // 3) 반품 증빙 사진(선택, D4) — File 이며 내용이 있는 것만. 0장 허용.
  const photos = formData
    .getAll("returnPhoto")
    .filter((f): f is File => f instanceof File && f.size > 0);

  // 4) 시각·월(KST) — 사진 저장 경로·returnRequestedAt 의 단일 기준.
  const now = new Date();
  const yearMonth = toYearMonthKst(now);

  // 5) 대상 신청 검증 — 본인·결제완료/수령확인인지 where 로 한 번에(권한·상태·race 동시 가드).
  const target = await prisma.purchaseRequest.findFirst({
    where: {
      id: requestId,
      requesterId: user.id,
      status: { in: ["PURCHASED", "RECEIVED"] },
    },
    select: { id: true },
  });
  if (!target) {
    return {
      ok: false,
      message: "본인의 결제완료·수령확인 신청만 반품 요청할 수 있습니다.",
    };
  }

  // 6) 사진 저장(트랜잭션 밖, AC8) — 있을 때만. 실패 시 저장분 정리.
  const stored: StoredFile[] = [];
  try {
    for (const photo of photos) {
      stored.push(await saveImage(photo, { yearMonth }));
    }
  } catch (error) {
    await cleanupStored(stored);
    const message =
      error instanceof Error
        ? error.message
        : "반품 사진 저장 중 오류가 발생했습니다.";
    return { ok: false, message };
  }

  // 7) 트랜잭션 — 상태 전이(race 가드) + 반품 사진마다 RETURN 첨부. 잔액 무변동(원장 미기록).
  try {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseRequest.updateMany({
        where: { id: requestId, status: { in: ["PURCHASED", "RECEIVED"] } }, // race 가드
        data: {
          status: "RETURN_REQUESTED",
          returnReason: reason,
          returnRequestedAt: now,
        },
      });
      if (moved.count === 0) throw new Error("RETURN_REQUEST_RACE");
      for (const s of stored) {
        await tx.attachment.create({
          data: {
            requestId,
            expenseId: null,
            batchId: null,
            type: "RETURN",
            filePath: s.filePath,
            originalName: s.originalName,
            mimeType: s.mimeType,
            sizeBytes: s.sizeBytes,
          },
        });
      }
    });

    revalidatePath("/purchases");
    return {
      ok: true,
      message: "반품 요청을 접수했습니다. 관리자 확정 후 잔액이 복원됩니다.",
    };
  } catch (error) {
    await cleanupStored(stored);
    console.error("[requestPurchaseReturn] 트랜잭션 실패:", error);
    const isRace =
      error instanceof Error && error.message === "RETURN_REQUEST_RACE";
    return {
      ok: false,
      message: isRace
        ? "이미 처리되었거나 반품 요청할 수 없는 신청입니다. 새로고침 후 다시 시도해 주세요."
        : "반품 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}
