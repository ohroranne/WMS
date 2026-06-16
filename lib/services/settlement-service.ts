// 월말 정산 대시보드 조회 서비스 (Story 5.2).
// 읽기 전용 — 원장·내역을 변경하지 않는다(트랜잭션·재계산 없음). 5.1 과 달리 회귀 위험이 낮다.
// 책임: DB 조회 + 평면 타입 매핑까지. 집계·누락·중복 "판정"은 lib/domain/settlement.ts 가 담당.

import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import {
  aggregateByCategory,
  aggregatePersonalByEmployee,
  findMissingEvidence,
  findUnreceivedPurchases,
  findDuplicateSuspects,
  type SettlementExpense,
  type SettlementPurchase,
  type SettlementCategory,
  type CategoryAggregate,
  type EmployeePersonalUsage,
  type MissingEvidence,
  type UnreceivedPurchase,
  type DuplicateGroup,
} from "@/lib/domain/settlement";

// 다월 조회 폭주 방지 안전 상한(8명·월 단위라 실제로는 닿지 않음 — 인계 메모 5).
const EXPENSE_SAFE_LIMIT = 5000;

export type SettlementData = {
  yearMonth: string;
  categoryAggregate: Record<SettlementCategory, CategoryAggregate>;
  employeeUsage: EmployeePersonalUsage[];
  missingEvidence: MissingEvidence[];
  unreceivedPurchases: UnreceivedPurchase[];
  duplicateGroups: DuplicateGroup[];
  // 안전 상한(EXPENSE_SAFE_LIMIT)에 닿아 일부 내역이 잘렸는지 — true 면 집계가 과소일 수 있다.
  // 8명·월 규모에선 도달 불가하나, 다월·대량 조회 확장 시 화면이 경고를 띄울 수 있도록 노출.
  truncated: boolean;
};

export type GetSettlementInput = {
  yearMonth: string; // "2026-05" (단일 월 — 페이지의 월 선택 필터)
  employeeId?: string;
  category?: SettlementCategory;
};

// yearMonth("2026-05") → 그 달의 KST 자정 범위 [gte, lt). PurchaseBatch.closedAt 필터용.
function monthRangeKst(yearMonth: string): { gte: Date; lt: Date } {
  const [yStr, mStr] = yearMonth.split("-");
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10); // 1~12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const gte = new Date(`${yearMonth}-01T00:00:00+09:00`);
  const lt = new Date(
    `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+09:00`,
  );
  return { gte, lt };
}

// 월말 정산 대시보드 1회 진입에 필요한 모든 집계를 읽기 전용으로 묶어 반환한다.
export async function getSettlementData(
  input: GetSettlementInput,
): Promise<SettlementData> {
  const { yearMonth, employeeId, category } = input;

  // 1) 해당 월 Expense + 증빙 count 매핑 (N+1 회피: 첨부·참석자·결제자명을 한 번에 include).
  //    employeeId·category 필터는 DB where 에서 좁혀 효율·정합성을 함께 확보.
  const rows = await prisma.expense.findMany({
    where: {
      yearMonth,
      ...(employeeId ? { payerId: employeeId } : {}),
      ...(category ? { category } : {}),
    },
    orderBy: { paidAt: "desc" },
    take: EXPENSE_SAFE_LIMIT,
    select: {
      id: true,
      payerId: true,
      category: true,
      amount: true,
      paidAt: true,
      merchant: true,
      yearMonth: true,
      status: true,
      dinnerRound: true,
      payer: { select: { name: true } },
      attachments: { select: { type: true } },
      attendees: { select: { id: true } },
    },
  });

  // 상한에 닿으면 일부 내역이 잘려 집계가 과소일 수 있음 → 화면 경고용 플래그.
  const truncated = rows.length >= EXPENSE_SAFE_LIMIT;

  const expenses: SettlementExpense[] = rows.map((r) => ({
    id: r.id,
    payerId: r.payerId,
    payerName: r.payer.name,
    category: r.category,
    amount: r.amount,
    paidAt: r.paidAt,
    merchant: r.merchant,
    yearMonth: r.yearMonth,
    status: r.status,
    receiptCount: r.attachments.filter((a) => a.type === "RECEIPT").length,
    attendeeCount: r.attendees.length,
    dinnerRound: r.dinnerRound,
  }));

  // 2) ACTIVE 직원 명단(사용 0원 직원도 표에 포함). employeeId 필터 시 해당 직원만.
  const users = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      ...(employeeId ? { id: employeeId } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  // 3) 온라인 구매 "수령 미확인"(D3) — 카테고리 필터가 걸리면 구매는 어느 Expense 카테고리에도
  //    속하지 않으므로 제외(전체 조회일 때만 합류). PurchaseRequest 는 batch 관계가 soft pointer 라
  //    배치를 먼저 조회한 뒤 batchId 로 신청을 조회한다.
  let unreceivedPurchases: UnreceivedPurchase[] = [];
  if (!category) {
    const { gte, lt } = monthRangeKst(yearMonth);
    const batches = await prisma.purchaseBatch.findMany({
      where: { status: "PAID", closedAt: { gte, lt } },
      select: { id: true, closedAt: true },
    });
    if (batches.length > 0) {
      const batchYm = new Map(
        batches.map((b) => [b.id, toYearMonthKst(b.closedAt)]),
      );
      const prs = await prisma.purchaseRequest.findMany({
        where: {
          status: "PURCHASED",
          batchId: { in: batches.map((b) => b.id) },
          ...(employeeId ? { requesterId: employeeId } : {}),
        },
        select: {
          id: true,
          itemName: true,
          itemUrl: true,
          quantity: true,
          estimatedAmount: true,
          status: true,
          batchId: true,
          requester: { select: { name: true } },
        },
      });
      const purchases: SettlementPurchase[] = prs.map((p) => ({
        id: p.id,
        requesterName: p.requester.name,
        itemName: p.itemName,
        itemUrl: p.itemUrl,
        quantity: p.quantity,
        estimatedAmount: p.estimatedAmount,
        status: p.status,
        paidYearMonth: (p.batchId && batchYm.get(p.batchId)) || yearMonth,
      }));
      unreceivedPurchases = findUnreceivedPurchases(purchases);
    }
  }

  // 4) 도메인 순수 함수로 집계·판정.
  return {
    yearMonth,
    categoryAggregate: aggregateByCategory(expenses),
    employeeUsage: aggregatePersonalByEmployee(expenses, users),
    missingEvidence: findMissingEvidence(expenses),
    unreceivedPurchases,
    duplicateGroups: findDuplicateSuspects(expenses),
    truncated,
  };
}
