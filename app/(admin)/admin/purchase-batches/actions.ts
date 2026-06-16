"use server";

import { promises as fs } from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { assertMonthOpen } from "@/lib/services/monthly-close-service";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";
import {
  CUTOFF_TIME_RE,
  PURCHASE_MAX_AMOUNT_KRW,
  nextCutoff,
} from "@/lib/domain/purchase-batch";
import { saveImage, getAbsolutePath, type StoredFile } from "@/lib/files";

// ─── Story 4.2: 정기 취합 & 관리자 일괄 결제 (규정 3.4조) ──────────────
// D2 manual-close: 페이지 진입 시 REQUESTED 조회·그룹핑이 곧 "취합". 결제·이월은
// 관리자 버튼으로 직접 실행. D3 확정 차감 = 관리자 입력 실제 결제액.
// 결제 1건당 PersonalLedger 에 RESERVE_RELEASE(+예약) + SPEND(−실제) 2행을 원 RESERVE 와
// 같은 yearMonth 로 기록 → 그 달 원장이 −실제결제액 으로 수렴(차액 자동 복원).
// 모든 액션 첫 줄 requireRole("ADMIN"). 입력은 Zod 로 서버 경계 재검증.

export type ScheduleConfigState = { ok: boolean; message?: string };
export type PayBatchState = { ok: boolean; message?: string; batchId?: string };
export type CarryOverState = { ok: boolean; message?: string };

// 저장된 영수증 파일 best-effort 정리(트랜잭션 실패 시 고아 파일 방지).
async function cleanupStored(stored: readonly StoredFile[]): Promise<void> {
  for (const s of stored) {
    try {
      await fs.unlink(getAbsolutePath(s.filePath));
    } catch {
      /* 정리 실패는 무시 (운영 모니터링 후속) */
    }
  }
}

// 현재 일정 설정(없으면 기본값)으로 다음 마감 시각 산정.
async function resolveCutoff(now: Date): Promise<Date> {
  const config = await prisma.scheduleConfig.findUnique({
    where: { id: "singleton" },
    select: { weekday: true, cutoffTime: true },
  });
  return nextCutoff({
    now,
    weekday: config?.weekday ?? 1,
    cutoffTime: config?.cutoffTime ?? "11:00",
  });
}

// ─── AC1: 정기 취합 일정 설정 ─────────────────────────────────────────
const ScheduleInput = z.object({
  weekday: z.coerce
    .number({ invalid_type_error: "요일을 선택하세요." })
    .int("요일이 올바르지 않습니다.")
    .min(0, "요일이 올바르지 않습니다.")
    .max(6, "요일이 올바르지 않습니다."),
  cutoffTime: z
    .string()
    .trim()
    .regex(CUTOFF_TIME_RE, '마감 시각은 "HH:MM" 형식이어야 합니다.'),
});

export async function updateScheduleConfig(
  _prev: ScheduleConfigState,
  formData: FormData,
): Promise<ScheduleConfigState> {
  const user = await requireRole("ADMIN");

  const parsed = ScheduleInput.safeParse({
    weekday: formData.get("weekday"),
    cutoffTime: formData.get("cutoffTime") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { weekday, cutoffTime } = parsed.data;

  try {
    await prisma.scheduleConfig.upsert({
      where: { id: "singleton" },
      update: { weekday, cutoffTime, updatedById: user.id },
      create: { id: "singleton", weekday, cutoffTime, updatedById: user.id },
    });
    revalidatePath("/admin/purchase-batches");
    return { ok: true, message: "취합 일정을 저장했습니다." };
  } catch (error) {
    console.error("[updateScheduleConfig] 실패:", error);
    return {
      ok: false,
      message: "일정 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// ─── AC3·4·6·8·10·11: 일괄 결제(확정 차감) ────────────────────────────
const PayInput = z.object({
  items: z
    .array(
      z.object({
        requestId: z.string().trim().min(1),
        actualAmount: z.coerce
          .number()
          .int("실제 결제액은 정수(원)만 입력하세요.")
          .min(1, "실제 결제액은 1원 이상이어야 합니다.")
          .max(
            PURCHASE_MAX_AMOUNT_KRW,
            `실제 결제액이 너무 큽니다(${PURCHASE_MAX_AMOUNT_KRW.toLocaleString("ko-KR")}원 이하).`,
          ),
      }),
    )
    .min(1, "결제할 신청을 1건 이상 선택하세요."),
  note: z.string().trim().max(500, "메모는 500자 이내로 입력하세요.").optional(),
});

export async function payPurchaseBatch(
  _prev: PayBatchState,
  formData: FormData,
): Promise<PayBatchState> {
  // 1) 권한 가드 — 관리자 전용.
  const user = await requireRole("ADMIN");

  // 2) items JSON 파싱 + Zod 검증.
  let itemsRaw: unknown;
  try {
    itemsRaw = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return { ok: false, message: "신청 목록 형식이 올바르지 않습니다." };
  }
  const parsed = PayInput.safeParse({
    items: itemsRaw,
    note: formData.get("note") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { items, note } = parsed.data;

  // 3) 영수증 파일 — File 이며 내용이 있는 것만. AC3·정합성 우선: 최소 1장 필수
  //    (증빙 없이 실제결제액만 기록되는 것을 차단 — [[feedback_integrity_over_convenience]]).
  const receiptFiles = formData
    .getAll("receipts")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (receiptFiles.length === 0) {
    return {
      ok: false,
      message: "영수증·주문 내역 사진을 최소 1장 첨부해 주세요.",
    };
  }

  const now = new Date();
  const yearMonth = toYearMonthKst(now);
  const cutoff = await resolveCutoff(now);

  // 3.5) 마감 월 차단 (Story 5.3) — 결제 SPEND/RESERVE_RELEASE 가 기록될 현재 월이
  //      CLOSED 면 일괄 결제 불가. 사진 저장 전에 차단해 고아 파일을 만들지 않는다.
  try {
    await assertMonthOpen(yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 4) 사진 저장(트랜잭션 밖) — DB 락 시간 최소화. 실패 시 저장분 정리.
  const stored: StoredFile[] = [];
  try {
    for (const file of receiptFiles) {
      stored.push(await saveImage(file, { yearMonth }));
    }
  } catch (error) {
    await cleanupStored(stored);
    const message =
      error instanceof Error
        ? error.message
        : "영수증 저장 중 오류가 발생했습니다.";
    return { ok: false, message };
  }

  // 5) 대상 신청 검증 — 모두 REQUESTED 인지(개수 일치). 신청자 이름은 오류 메시지용.
  const targets = await prisma.purchaseRequest.findMany({
    where: { id: { in: items.map((i) => i.requestId) }, status: "REQUESTED" },
    select: { id: true, requesterId: true, requester: { select: { name: true } } },
  });
  if (targets.length !== items.length) {
    await cleanupStored(stored);
    return {
      ok: false,
      message:
        "이미 취소·결제된 신청이 포함되어 있습니다. 새로고침 후 다시 시도해 주세요.",
    };
  }
  const nameByRequestId = new Map(
    targets.map((t) => [t.id, t.requester.name]),
  );

  // 6) 트랜잭션(AC8) — 배치 생성 + 신청별 상태 전이·확정 차감 2행 + 합 재검증 + 영수증.
  try {
    const batch = await prisma.$transaction(async (tx) => {
      const created = await tx.purchaseBatch.create({
        data: {
          scheduledAt: cutoff,
          closedAt: now,
          status: "PAID",
          totalAmount: items.reduce((s, i) => s + i.actualAmount, 0),
          adminId: user.id,
          note: note && note.length > 0 ? note : null,
        },
      });

      for (const it of items) {
        // race 보호 — REQUESTED 인 행만 전이. 이미 취소·결제됐으면 count 0 → 전체 롤백.
        const moved = await tx.purchaseRequest.updateMany({
          where: { id: it.requestId, status: "REQUESTED" },
          data: { status: "PURCHASED", batchId: created.id },
        });
        if (moved.count === 0) throw new Error("BATCH_RACE");

        // 원 RESERVE 행 — 복원 yearMonth·예약액의 단일 진실(4.1 취소와 동일).
        const reserve = await tx.personalLedger.findFirst({
          where: { relatedRequestId: it.requestId, type: "RESERVE" },
          select: { userId: true, yearMonth: true, amount: true },
        });
        if (!reserve) throw new Error("RESERVE_MISSING");

        // 예약 해제(+예약액) — 원 RESERVE(음수)의 반대. 같은 달.
        await tx.personalLedger.create({
          data: {
            userId: reserve.userId,
            yearMonth: reserve.yearMonth,
            type: "RESERVE_RELEASE",
            amount: -reserve.amount,
            relatedRequestId: it.requestId,
            memo: "구매 결제 확정 — 예약 해제",
          },
        });
        // 실제 사용(−실제결제액) — 같은 달. 그 달 합 = (−예약)+(+예약)+(−실제) = −실제.
        await tx.personalLedger.create({
          data: {
            userId: reserve.userId,
            yearMonth: reserve.yearMonth,
            type: "SPEND",
            amount: -it.actualAmount,
            relatedRequestId: it.requestId,
            memo: `온라인 구매 결제(${it.actualAmount.toLocaleString("ko-KR")}원)`,
          },
        });

        // 초과 가드 — 그 신청자·그 달 합이 음수면 실제결제액이 가용 잔액 초과.
        const post = await tx.personalLedger.findMany({
          where: { userId: reserve.userId, yearMonth: reserve.yearMonth },
          select: { type: true, amount: true },
        });
        if (computePersonalBalance(post).balanceKrw < 0) {
          throw new Error(`INSUFFICIENT_BALANCE:${it.requestId}`);
        }
      }

      // 영수증·주문내역 — 배치 단위 N장(한 온라인 주문 = 1건). 증빙 1종(RECEIPT).
      for (const s of stored) {
        await tx.attachment.create({
          data: {
            batchId: created.id,
            expenseId: null,
            type: "RECEIPT",
            filePath: s.filePath,
            originalName: s.originalName,
            mimeType: s.mimeType,
            sizeBytes: s.sizeBytes,
          },
        });
      }

      return created;
    });

    revalidatePath("/admin/purchase-batches");
    revalidatePath("/dashboard");
    revalidatePath("/expenses/personal");
    revalidatePath("/purchases");
    return { ok: true, message: "일괄 결제를 완료했습니다.", batchId: batch.id };
  } catch (error) {
    // 보상 — 트랜잭션 실패 시 저장된 영수증은 고아 파일. best-effort 삭제.
    await cleanupStored(stored);
    console.error("[payPurchaseBatch] 트랜잭션 실패:", error);
    const msg = error instanceof Error ? error.message : "";
    if (msg === "BATCH_RACE") {
      return {
        ok: false,
        message:
          "이미 취소·결제된 신청이 포함되어 있습니다. 새로고침 후 다시 시도해 주세요.",
      };
    }
    if (msg.startsWith("INSUFFICIENT_BALANCE:")) {
      const rid = msg.slice("INSUFFICIENT_BALANCE:".length);
      const name = nameByRequestId.get(rid) ?? "해당";
      return {
        ok: false,
        message: `${name} 님 신청의 실제 결제액이 신청자 가용 잔액을 초과합니다. 금액을 확인해 주세요.`,
      };
    }
    return {
      ok: false,
      message: "일괄 결제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// ─── AC5: 담당자 부재 시 다음 주기로 이월 ─────────────────────────────
const CarryOverInput = z.object({
  note: z.string().trim().max(500, "메모는 500자 이내로 입력하세요.").optional(),
});

export async function carryOverPurchaseCycle(
  _prev: CarryOverState,
  formData: FormData,
): Promise<CarryOverState> {
  const user = await requireRole("ADMIN");

  const parsed = CarryOverInput.safeParse({
    note: formData.get("note") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { note } = parsed.data;

  const now = new Date();
  const cutoff = await resolveCutoff(now);

  try {
    // 신청(PurchaseRequest)은 건드리지 않는다 — REQUESTED 그대로 다음 주기에 재취합.
    await prisma.purchaseBatch.create({
      data: {
        scheduledAt: cutoff,
        closedAt: now,
        status: "CARRIED_OVER",
        totalAmount: 0,
        adminId: user.id,
        note: note && note.length > 0 ? note : "담당자 부재로 이월",
      },
    });
    revalidatePath("/admin/purchase-batches");
    return { ok: true, message: "이번 주기를 다음 주기로 이월했습니다." };
  } catch (error) {
    console.error("[carryOverPurchaseCycle] 실패:", error);
    return {
      ok: false,
      message: "이월에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}
