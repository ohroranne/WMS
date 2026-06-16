"use server";

import { promises as fs } from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isMonthClosed } from "@/lib/services/monthly-close-service";
import { toYearMonthKst } from "@/lib/domain/expense";
import {
  computePersonalBalance,
  computeReturnRefund,
} from "@/lib/domain/personal-snack";
import {
  canAdminFinalizeReturn,
  canAdminRejectReturn,
  type PurchaseRequestStatus,
} from "@/lib/domain/purchase-request";
import { saveImage, getAbsolutePath, type StoredFile } from "@/lib/files";

// ─── Story 4.4: 관리자 반품 확정·반려 (규정 3.4조 · 3.2조 한도) ──────────
// D1 2단계 승인 — 잔액 복원은 오직 관리자 확정(finalizePurchaseReturn) 시점.
//   · 경로 A 확정: RETURN_REQUESTED → RETURNED (신청자 요청 건)
//   · 경로 B 단독: PURCHASED|RECEIVED → RETURNED (요청 없이 관리자가 직접)
//   · 경로 A 반려: RETURN_REQUESTED → 원 상태(receivedAt 추론) (rejectPurchaseReturn)
// D3 복원은 항상 현재(열린) 달에 REFUND(+원결제 전액) 기록 + 교차월 한도 초과분만 EXPIRE.
//   원 SPEND 월은 읽기만(과거 달 비침범). 잔액 순증가 = refund − expired.
// 모든 액션 첫 줄 requireRole("ADMIN"). 입력은 Zod 로 서버 경계 재검증.

export type FinalizeReturnState = { ok: boolean; message?: string };
export type RejectReturnState = { ok: boolean; message?: string };

// 저장된 반품 사진 best-effort 정리(트랜잭션 실패 시 고아 파일 방지 — 4.2/4.3 동형).
async function cleanupStored(stored: readonly StoredFile[]): Promise<void> {
  for (const s of stored) {
    try {
      await fs.unlink(getAbsolutePath(s.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
  }
}

// ─── 반품 확정(경로 A 확정 + 경로 B 단독 통합) — 잔액 복원 ────────────────
const FinalizeInput = z.object({
  requestId: z.string().trim().min(1, "신청 식별자가 필요합니다."),
  // 사유는 선택 입력 — 경로 A 확정은 기존 returnReason 재사용, 경로 B 단독은 필수(5에서 강제).
  reason: z
    .string()
    .trim()
    .max(500, "반품 사유는 500자 이내로 입력해 주세요.")
    .optional(),
});

export async function finalizePurchaseReturn(
  _prev: FinalizeReturnState,
  formData: FormData,
): Promise<FinalizeReturnState> {
  // 1) 권한 가드 — 관리자만.
  await requireRole("ADMIN");

  // 2) Zod 입력 검증(사유 선택). 사진은 선택 — 별도 처리.
  const parsed = FinalizeInput.safeParse({
    requestId: formData.get("requestId") ?? "",
    reason: formData.get("reason") ?? undefined,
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

  // 4) 시각·월(KST) — 사진 저장 경로·returnedAt·복원 원장의 단일 기준.
  const now = new Date();
  const currentYearMonth = toYearMonthKst(now);

  // 5) 대상 조회 + 상태·사유 가드.
  const existing = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      requesterId: true,
      status: true,
      receivedAt: true,
      returnReason: true,
    },
  });
  if (!existing) {
    return { ok: false, message: "신청을 찾을 수 없습니다." };
  }
  if (!canAdminFinalizeReturn(existing.status as PurchaseRequestStatus)) {
    return { ok: false, message: "반품 확정할 수 없는 상태입니다." };
  }
  // 사유 강제 — 경로 B 단독에서 메모 필수 보장(경로 A 확정은 기존 returnReason 재사용).
  const finalReason = (reason?.trim() || existing.returnReason || "").trim();
  if (!finalReason) {
    return { ok: false, message: "반품 사유를 입력해 주세요." };
  }

  // 5.5) 마감 월 차단 (Story 5.3 AC4) — 반품은 원 결제(SPEND) 월의 잔액을 복원(금액 변동)하므로
  //      그 원 결제월이 CLOSED 면 차단한다(전용 안내). 판정 기준월 = 원 SPEND 가 기록된 yearMonth.
  //      사진 저장 전에 차단해 고아 파일을 만들지 않는다.
  const spendRow = await prisma.personalLedger.findFirst({
    where: { relatedRequestId: requestId, type: "SPEND" },
    select: { yearMonth: true },
  });
  if (spendRow && (await isMonthClosed(spendRow.yearMonth))) {
    return {
      ok: false,
      message: `${spendRow.yearMonth}월이 마감되어 반품할 수 없습니다. 해당 월을 마감 해제한 뒤 반품하세요.`,
    };
  }

  // 6) 사진 저장(트랜잭션 밖, AC8) — 있을 때만. 실패 시 저장분 정리.
  const stored: StoredFile[] = [];
  try {
    for (const photo of photos) {
      stored.push(await saveImage(photo, { yearMonth: currentYearMonth }));
    }
  } catch (error) {
    await cleanupStored(stored);
    const message =
      error instanceof Error
        ? error.message
        : "반품 사진 저장 중 오류가 발생했습니다.";
    return { ok: false, message };
  }

  // 7) 트랜잭션(AC5·6) — 상태 전이(race 가드) + 원 SPEND 조회 + 현재 잔액 합산
  //    + REFUND(+원결제 전액) [+EXPIRE(−초과분)] + 반품 사진 RETURN 첨부.
  try {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseRequest.updateMany({
        where: {
          id: requestId,
          status: { in: ["PURCHASED", "RECEIVED", "RETURN_REQUESTED"] },
        },
        data: { status: "RETURNED", returnedAt: now, returnReason: finalReason },
      });
      if (moved.count === 0) throw new Error("RETURN_RACE");

      // 원 SPEND — 복원 금액·원 결제 월의 단일 진실(4.2 가 기록).
      const spend = await tx.personalLedger.findFirst({
        where: { relatedRequestId: requestId, type: "SPEND" },
        select: { userId: true, yearMonth: true, amount: true },
      });
      if (!spend) throw new Error("SPEND_MISSING");
      const spentAmount = Math.abs(spend.amount);

      // 현재(열린) 달 가용 잔액(복원 반영 전) — 교차월 한도 계산용.
      const curEntries = await tx.personalLedger.findMany({
        where: { userId: spend.userId, yearMonth: currentYearMonth },
        select: { type: true, amount: true },
      });
      const { balanceKrw } = computePersonalBalance(curEntries);

      const { refund, expired, yearMonth } = computeReturnRefund({
        spentAmount,
        originalYearMonth: spend.yearMonth,
        currentYearMonth,
        currentBalanceKrw: balanceKrw,
      });

      // REFUND 는 원 결제 전액(computeReturnRefund.refund), EXPIRE 는 한도 초과분만.
      // 둘의 순효과 = refund − expired = 복원 가능액(잔액은 40,000 을 넘지 않음).
      // refund 에 순액을 넣지 말 것 — EXPIRE 와 합쳐 이중 차감됨.
      if (refund > 0) {
        await tx.personalLedger.create({
          data: {
            userId: spend.userId,
            yearMonth,
            type: "REFUND",
            amount: refund,
            relatedRequestId: requestId,
            memo: `반품 복원 — 원 결제 ${spend.yearMonth}`,
          },
        });
      }
      if (expired > 0) {
        await tx.personalLedger.create({
          data: {
            userId: spend.userId,
            yearMonth,
            type: "EXPIRE",
            amount: -expired,
            relatedRequestId: requestId,
            memo: `반품 복원 한도(40,000원) 초과 소멸 — 원 결제 ${spend.yearMonth}`,
          },
        });
      }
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

    revalidatePath("/admin/purchase-returns");
    revalidatePath("/purchases");
    revalidatePath("/dashboard");
    revalidatePath("/expenses/personal");
    return { ok: true, message: "반품을 확정하고 잔액을 복원했습니다." };
  } catch (error) {
    await cleanupStored(stored);
    console.error("[finalizePurchaseReturn] 트랜잭션 실패:", error);
    if (error instanceof Error && error.message === "RETURN_RACE") {
      return {
        ok: false,
        message:
          "이미 반품 처리되었거나 확정할 수 없는 신청입니다. 새로고침 후 다시 시도해 주세요.",
      };
    }
    if (error instanceof Error && error.message === "SPEND_MISSING") {
      return {
        ok: false,
        message:
          "결제 내역을 찾을 수 없어 반품을 확정할 수 없습니다. 관리자에게 문의하세요.",
      };
    }
    return {
      ok: false,
      message: "반품 확정에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// ─── 반품 요청 반려(경로 A) — 원 상태 복귀, 잔액 무변동 ───────────────────
const RejectInput = z.object({
  requestId: z.string().trim().min(1, "신청 식별자가 필요합니다."),
  reason: z
    .string()
    .trim()
    .max(500, "반려 사유는 500자 이내로 입력해 주세요.")
    .optional(),
});

export async function rejectPurchaseReturn(
  _prev: RejectReturnState,
  formData: FormData,
): Promise<RejectReturnState> {
  // 1) 권한 가드 — 관리자만.
  await requireRole("ADMIN");

  // 2) Zod 입력 검증(반려 사유 선택).
  const parsed = RejectInput.safeParse({
    requestId: formData.get("requestId") ?? "",
    reason: formData.get("reason") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { requestId, reason } = parsed.data;

  // 3) 대상 조회 + 상태 가드. receivedAt 으로 복귀 상태 추론.
  const target = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    select: { id: true, status: true, receivedAt: true },
  });
  if (!target) {
    return { ok: false, message: "신청을 찾을 수 없습니다." };
  }
  if (!canAdminRejectReturn(target.status as PurchaseRequestStatus)) {
    return { ok: false, message: "반려할 수 있는 반품 요청이 아닙니다." };
  }
  // 요청 전 수령 여부로 복귀 상태 결정(receivedAt 채워져 있으면 RECEIVED, 아니면 PURCHASED).
  const revertTo = target.receivedAt != null ? "RECEIVED" : "PURCHASED";

  // 4) 트랜잭션 — 상태 전이(race 가드)만. 원장 무변경(잔액 무변동).
  try {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseRequest.updateMany({
        where: { id: requestId, status: "RETURN_REQUESTED" },
        data: {
          status: revertTo,
          returnRequestedAt: null,
          returnReason: reason ? `반려됨 — ${reason}` : null,
        },
      });
      if (moved.count === 0) throw new Error("REJECT_RACE");
    });

    revalidatePath("/admin/purchase-returns");
    revalidatePath("/purchases");
    return { ok: true, message: "반품 요청을 반려했습니다." };
  } catch (error) {
    console.error("[rejectPurchaseReturn] 트랜잭션 실패:", error);
    return {
      ok: false,
      message:
        "반려에 실패했습니다. 이미 처리되었거나 처리할 수 없는 요청일 수 있습니다.",
    };
  }
}
