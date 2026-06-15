// 사용 내역 수정·삭제 승인 재계산 서비스 (Story 5.1).
// 트랜잭션·오케스트레이션 레이어 — 판정 규칙은 lib/domain/edit-request.ts 가 담당.
//
// 핵심 책임(AC4·AC5 공유 경로 — D6):
//   · applyApprovedDelete: Expense.status → VOID(소프트 삭제) + 역분개 REFUND(+amount)
//   · applyApprovedEdit:   변경 필드만 Expense 갱신 + (금액 변경 시) REFUND(+old)·SPEND(−new)
// 두 함수 모두 호출 측(요청 승인 액션·관리자 직접 액션)이 같은 트랜잭션 핸들(tx)을 넘겨
// 동일 재계산 경로를 공유한다 → 잔액·예산 정합성 로직을 한 곳에만 둔다(중복·불일치 방지).
//
// 정합성 규칙(coding-standards):
//   · 잔액·예산 컬럼 직접 수정 금지 — 항상 거래내역(Ledger) 행 추가.
//   · 삭제·금액수정 모두 **같은 yearMonth** 안에서 상쇄(REFUND(+)·SPEND(−)) → 이월·소멸 정합.
//   · enum 신설 없이 기존 REFUND/SPEND/VOID 재사용(4.4 답습).
//   · 금액 증액 승인이 잔액/예산을 음수로 만들면 INSUFFICIENT_ON_APPROVE 로 차단.

import type { Prisma } from "@prisma/client";
import { parsePaidAtKst } from "@/lib/domain/expense";
import {
  validateProposedChanges,
  type ProposedChanges,
  type ExpenseCategoryValue,
} from "@/lib/domain/edit-request";
import { computePersonalBalance } from "@/lib/domain/personal-snack";
import { computeCommonBudgetBalance } from "@/lib/domain/common-budget";

// 트랜잭션 핸들(prisma.$transaction(async (tx) => ...) 의 tx).
type Tx = Prisma.TransactionClient;

// 서비스가 다루는 Expense 최소 스냅샷 — 호출 측이 조회해 넘긴다.
// paidAtYmd: 현재 결제일 "YYYY-MM-DD"(KST) — 도메인 재검증의 변경 판정 기준.
export type ServiceExpense = {
  id: string;
  payerId: string;
  category: ExpenseCategoryValue;
  amount: number;
  yearMonth: string;
  paidAtYmd: string;
  merchant: string;
  items: string | null;
  memo: string | null;
  dinnerRound: string | null;
};

// 서비스가 throw 하는 도메인 오류 코드 — 액션이 사용자 메시지로 변환한다.
export const EDIT_SERVICE_ERROR = {
  NOT_ACTIVE: "EXPENSE_NOT_ACTIVE", // 이미 환불/취소/삭제된 내역(race)
  VALIDATION: "EDIT_VALIDATION_FAILED", // 승인 시점 재검증 실패(요청 후 원 내역 변동 등)
  INSUFFICIENT: "INSUFFICIENT_ON_APPROVE", // 금액 증액이 잔액/예산을 음수로 만듦
} as const;

// ─── 삭제 승인: status → VOID + 역분개 REFUND(+amount) ────────────────────
// 연결 ExpenseAttendee(참석자)·Attachment(영수증·물품 사진)는 **삭제하지 않고 보존**한다
// (증빙 보존 — 규정 6장 정합성, 4.4 VOID 처리 동일). 집계·조회는 status==="ACTIVE" 로
// VOID 를 제외하므로 잔존 레코드가 정산에 영향 없음.
export async function applyApprovedDelete(
  tx: Tx,
  expense: ServiceExpense,
  opts: { memo?: string } = {},
): Promise<void> {
  // (i) race 보호 — ACTIVE 만 VOID 로 전이. 동시 처리로 이미 바뀌었으면 count 0 → throw(자동 롤백).
  const moved = await tx.expense.updateMany({
    where: { id: expense.id, status: "ACTIVE" },
    data: { status: "VOID" },
  });
  if (moved.count === 0) throw new Error(EDIT_SERVICE_ERROR.NOT_ACTIVE);

  const memo = opts.memo ?? "관리자 삭제 승인";

  // (ii) 역분개 REFUND(+amount) — 원 결제 yearMonth 그대로(같은 달 SPEND(−)와 상쇄).
  if (expense.category === "PERSONAL_SNACK") {
    await tx.personalLedger.create({
      data: {
        userId: expense.payerId,
        yearMonth: expense.yearMonth,
        type: "REFUND",
        amount: expense.amount,
        relatedExpenseId: expense.id,
        memo,
      },
    });
  } else {
    await tx.commonBudgetLedger.create({
      data: {
        category: expense.category, // TEAM_DINNER | COMMON_WELFARE
        yearMonth: expense.yearMonth,
        type: "REFUND",
        amount: expense.amount,
        relatedExpenseId: expense.id,
        memo,
      },
    });
  }
}

// ─── 수정 승인: 변경 필드만 갱신 + (금액 변경 시) 원장 역분개·재적용 ───────────
// 비금액 필드(merchant/memo/paidAt 동월/items/dinnerRound)만 바뀌면 원장 변동 없음.
// 금액이 바뀌면 REFUND(+old, "수정 전 금액 복원") + SPEND(−new, "수정 후 금액") 2행.
export async function applyApprovedEdit(
  tx: Tx,
  expense: ServiceExpense,
  proposed: ProposedChanges,
  opts: { ledgerMemoPrefix?: string } = {},
): Promise<void> {
  // 승인 시점 재검증 — 요청 생성 후 원 내역이 바뀌었을 수 있어 도메인 단일 기준으로 다시 본다.
  const v = validateProposedChanges(
    {
      category: expense.category,
      amount: expense.amount,
      merchant: expense.merchant,
      items: expense.items,
      memo: expense.memo,
      dinnerRound: expense.dinnerRound,
      paidAtYmd: expense.paidAtYmd,
      yearMonth: expense.yearMonth,
    },
    proposed,
  );
  if (!v.ok) throw new Error(EDIT_SERVICE_ERROR.VALIDATION);

  // (i) 변경할 Expense 필드 구성(실제로 바뀌는 필드만).
  const data: Prisma.ExpenseUpdateManyMutationInput = {};
  if (v.changedFields.includes("amount") && proposed.amount !== undefined) {
    data.amount = proposed.amount;
  }
  if (v.changedFields.includes("paidAt") && proposed.paidAt !== undefined) {
    const d = parsePaidAtKst(proposed.paidAt);
    if (!d) throw new Error(EDIT_SERVICE_ERROR.VALIDATION);
    data.paidAt = d; // yearMonth 는 교차월 차단으로 동일 — 갱신 불필요.
  }
  if (v.changedFields.includes("merchant") && proposed.merchant !== undefined) {
    data.merchant = proposed.merchant.trim();
  }
  if (v.changedFields.includes("items")) {
    const t = (proposed.items ?? "").trim();
    data.items = t.length > 0 ? t : null;
  }
  if (v.changedFields.includes("memo")) {
    const t = (proposed.memo ?? "").trim();
    data.memo = t.length > 0 ? t : null;
  }
  if (v.changedFields.includes("dinnerRound") && proposed.dinnerRound !== undefined) {
    data.dinnerRound = proposed.dinnerRound.trim();
  }

  // (ii) race 보호 — ACTIVE 만 수정.
  const moved = await tx.expense.updateMany({
    where: { id: expense.id, status: "ACTIVE" },
    data,
  });
  if (moved.count === 0) throw new Error(EDIT_SERVICE_ERROR.NOT_ACTIVE);

  // (iii) 금액 변경이면 원장 역분개+재적용 + 음수 방지 재검증.
  if (v.changedFields.includes("amount") && proposed.amount !== undefined) {
    const oldAmount = expense.amount;
    const newAmount = proposed.amount;
    const prefix = opts.ledgerMemoPrefix ?? "수정 승인";

    if (expense.category === "PERSONAL_SNACK") {
      await tx.personalLedger.create({
        data: {
          userId: expense.payerId,
          yearMonth: expense.yearMonth,
          type: "REFUND",
          amount: oldAmount,
          relatedExpenseId: expense.id,
          memo: `${prefix} — 수정 전 금액 복원`,
        },
      });
      await tx.personalLedger.create({
        data: {
          userId: expense.payerId,
          yearMonth: expense.yearMonth,
          type: "SPEND",
          amount: -newAmount,
          relatedExpenseId: expense.id,
          memo: `${prefix} — 수정 후 금액`,
        },
      });
      // 음수 방지 — 금액 증가가 가용 잔액을 음수로 만들면 차단(승인으로 한도 깨짐 방지).
      if (newAmount > oldAmount) {
        const rows = await tx.personalLedger.findMany({
          where: { userId: expense.payerId, yearMonth: expense.yearMonth },
          select: { type: true, amount: true },
        });
        if (computePersonalBalance(rows).balanceKrw < 0) {
          throw new Error(EDIT_SERVICE_ERROR.INSUFFICIENT);
        }
      }
    } else {
      await tx.commonBudgetLedger.create({
        data: {
          category: expense.category,
          yearMonth: expense.yearMonth,
          type: "REFUND",
          amount: oldAmount,
          relatedExpenseId: expense.id,
          memo: `${prefix} — 수정 전 금액 복원`,
        },
      });
      await tx.commonBudgetLedger.create({
        data: {
          category: expense.category,
          yearMonth: expense.yearMonth,
          type: "SPEND",
          amount: -newAmount,
          relatedExpenseId: expense.id,
          memo: `${prefix} — 수정 후 금액`,
        },
      });
      // 음수 방지 — 공동 예산도 금액 증가 승인이 예산을 음수로 만들면 차단.
      if (newAmount > oldAmount) {
        const rows = await tx.commonBudgetLedger.findMany({
          where: { category: expense.category, yearMonth: expense.yearMonth },
          select: { amount: true },
        });
        if (computeCommonBudgetBalance(rows).balanceKrw < 0) {
          throw new Error(EDIT_SERVICE_ERROR.INSUFFICIENT);
        }
      }
    }
  }
}
