import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { getSettlementData } from "@/lib/services/settlement-service";
import type { Category, ExpenseStatus, PurchaseStatus } from "@prisma/client";

// Story 5.2 월말 정산 대시보드 — 실 PostgreSQL(welfare_test) 통합.
// getSettlementData 는 읽기 전용이라 auth·트랜잭션 mock 이 필요 없다 — 시드 후 직접 호출해 검증.
// reset-db setupFile 이 각 테스트 직전 모든 테이블 TRUNCATE.

const YEAR_MONTH = "2026-06";

function kst(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+09:00`);
}

async function createUser(
  i: number,
  status: "ACTIVE" | "INACTIVE" = "ACTIVE",
) {
  return prisma.user.create({
    data: {
      email: `u${i}@decasight.com`,
      name: `직원${i}`,
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
      status,
    },
  });
}

// Expense + RECEIPT 첨부 N장 + 참석자 N명 시드.
async function seedExpense(opts: {
  payerId: string;
  category: Category;
  amount: number;
  ymd: string; // "2026-06-10"
  yearMonth?: string;
  merchant?: string;
  status?: ExpenseStatus;
  receipts?: number;
  attendees?: number;
}) {
  const expense = await prisma.expense.create({
    data: {
      payerId: opts.payerId,
      category: opts.category,
      amount: opts.amount,
      paidAt: kst(opts.ymd),
      merchant: opts.merchant ?? "테스트매장",
      yearMonth: opts.yearMonth ?? YEAR_MONTH,
      status: opts.status ?? "ACTIVE",
    },
  });
  for (let r = 0; r < (opts.receipts ?? 0); r++) {
    await prisma.attachment.create({
      data: {
        expenseId: expense.id,
        type: "RECEIPT",
        filePath: `${YEAR_MONTH}/r${expense.id}-${r}.jpg`,
        originalName: "receipt.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 3,
      },
    });
  }
  for (let a = 0; a < (opts.attendees ?? 0); a++) {
    await prisma.expenseAttendee.create({
      data: { expenseId: expense.id, name: `참석자${a}` },
    });
  }
  return expense;
}

// PAID 배치 + PurchaseRequest 시드.
async function seedPurchase(opts: {
  requesterId: string;
  status: PurchaseStatus;
  closedYmd: string; // 배치 결제일
  amount?: number;
  itemName?: string;
}) {
  const batch = await prisma.purchaseBatch.create({
    data: {
      scheduledAt: kst(opts.closedYmd),
      closedAt: kst(opts.closedYmd),
      status: "PAID",
      totalAmount: opts.amount ?? 30000,
    },
  });
  return prisma.purchaseRequest.create({
    data: {
      requesterId: opts.requesterId,
      itemName: opts.itemName ?? null,
      itemUrl: "https://example.com/item",
      quantity: 1,
      estimatedAmount: opts.amount ?? 30000,
      reservedAmount: opts.amount ?? 30000,
      status: opts.status,
      batchId: batch.id,
    },
  });
}

// 표준 시드: u1·u2·u3(ACTIVE), u3 는 개인 사용 0원. 누락·중복·수령미확인을 모두 포함.
async function seedStandard() {
  const [u1, u2, u3] = await Promise.all([
    createUser(1),
    createUser(2),
    createUser(3),
  ]);

  // 개인 간식비
  await seedExpense({ payerId: u1.id, category: "PERSONAL_SNACK", amount: 10000, ymd: "2026-06-02", receipts: 1 });
  await seedExpense({ payerId: u1.id, category: "PERSONAL_SNACK", amount: 5000, ymd: "2026-06-03", receipts: 0 }); // 영수증 누락
  await seedExpense({ payerId: u1.id, category: "PERSONAL_SNACK", amount: 9999, ymd: "2026-06-04", status: "VOID", receipts: 0 }); // VOID 제외
  // 중복 의심: 같은 결제자·금액·일자·매장 2건(매장명 대소문자·공백·시각 차이)
  await seedExpense({ payerId: u2.id, category: "PERSONAL_SNACK", amount: 7000, ymd: "2026-06-10", merchant: "GS25", receipts: 1 });
  await seedExpense({ payerId: u2.id, category: "PERSONAL_SNACK", amount: 7000, ymd: "2026-06-10", merchant: " gs25 ", receipts: 1 });

  // 회식비
  await seedExpense({ payerId: u2.id, category: "TEAM_DINNER", amount: 80000, ymd: "2026-06-05", receipts: 1, attendees: 2 });
  await seedExpense({ payerId: u3.id, category: "TEAM_DINNER", amount: 50000, ymd: "2026-06-06", receipts: 1, attendees: 0 }); // 참석자 누락

  // 공용 복지비
  await seedExpense({ payerId: u3.id, category: "COMMON_WELFARE", amount: 20000, ymd: "2026-06-07", receipts: 0 }); // 영수증 누락

  // 다른 달(2026-05) — 당월 집계에 섞이면 안 됨
  await seedExpense({ payerId: u1.id, category: "PERSONAL_SNACK", amount: 6000, ymd: "2026-05-20", yearMonth: "2026-05", receipts: 1 });

  // 온라인 구매: PURCHASED(수령 미확인) + RECEIVED(제외)
  await seedPurchase({ requesterId: u1.id, status: "PURCHASED", closedYmd: "2026-06-15", amount: 30000, itemName: "엠오이칼 레몬 캔디" });
  await seedPurchase({ requesterId: u2.id, status: "RECEIVED", closedYmd: "2026-06-15", amount: 40000 });

  return { u1, u2, u3 };
}

describe("getSettlementData — 실 PostgreSQL 집계·누락·중복·필터 검증", () => {
  it("① 카테고리별 합계가 ACTIVE 만 반영(VOID 제외)하고 다른 달을 섞지 않는다", async () => {
    await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH });

    // 개인: 10000 + 5000 + 7000 + 7000 = 29000 (VOID 9999·5월 6000 제외)
    expect(data.categoryAggregate.PERSONAL_SNACK).toEqual({ count: 4, totalKrw: 29000 });
    expect(data.categoryAggregate.TEAM_DINNER).toEqual({ count: 2, totalKrw: 130000 });
    expect(data.categoryAggregate.COMMON_WELFARE).toEqual({ count: 1, totalKrw: 20000 });
  });

  it("② 직원별 개인 사용액이 정확하고 사용 0원 직원도 포함된다", async () => {
    const { u1, u2, u3 } = await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH });

    const byId = new Map(data.employeeUsage.map((r) => [r.userId, r]));
    expect(byId.get(u1.id)).toMatchObject({ usedKrw: 15000, count: 2 });
    expect(byId.get(u2.id)).toMatchObject({ usedKrw: 14000, count: 2 });
    expect(byId.get(u3.id)).toMatchObject({ usedKrw: 0, count: 0 }); // 0원 포함
  });

  it("③④ 영수증 없는 개인·공용과 참석자 없는 회식이 누락에 표시된다", async () => {
    await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH });

    const reasons = data.missingEvidence.map((m) => `${m.category}:${m.reason}`).sort();
    expect(reasons).toEqual([
      "COMMON_WELFARE:영수증 누락",
      "PERSONAL_SNACK:영수증 누락",
      "TEAM_DINNER:참석자 명단 누락",
    ]);
  });

  it("⑤ 같은 결제자·금액·일자·매장 2건이 하나의 중복 의심 그룹이 된다", async () => {
    await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH });

    expect(data.duplicateGroups).toHaveLength(1);
    expect(data.duplicateGroups[0].count).toBe(2);
    expect(data.duplicateGroups[0].amount).toBe(7000);
  });

  it("⑦ 해당 월 결제된 PURCHASED 구매가 '수령 미확인'으로 표시되고 RECEIVED 는 제외된다", async () => {
    const { u1 } = await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH });

    expect(data.unreceivedPurchases).toHaveLength(1);
    expect(data.unreceivedPurchases[0]).toMatchObject({
      requesterName: "직원1",
      itemName: "엠오이칼 레몬 캔디",
      estimatedAmount: 30000,
      paidYearMonth: "2026-06",
      reason: "수령 미확인",
    });
  });

  it("⑥ 직원 필터: 해당 직원 내역·사용액·수령미확인만 좁혀진다", async () => {
    const { u1 } = await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH, employeeId: u1.id });

    // u1 의 개인 간식비만: 10000 + 5000 = 15000
    expect(data.categoryAggregate.PERSONAL_SNACK).toEqual({ count: 2, totalKrw: 15000 });
    expect(data.categoryAggregate.TEAM_DINNER.count).toBe(0);
    // 직원 표는 u1 한 명만
    expect(data.employeeUsage).toHaveLength(1);
    expect(data.employeeUsage[0].userId).toBe(u1.id);
    // 누락은 u1 의 영수증 누락 1건
    expect(data.missingEvidence).toHaveLength(1);
    expect(data.missingEvidence[0].category).toBe("PERSONAL_SNACK");
    // 수령 미확인은 u1 의 구매 1건
    expect(data.unreceivedPurchases).toHaveLength(1);
  });

  it("⑥ 카테고리 필터: 회식비만 집계되고 구매(수령 미확인)는 제외된다", async () => {
    await seedStandard();
    const data = await getSettlementData({ yearMonth: YEAR_MONTH, category: "TEAM_DINNER" });

    expect(data.categoryAggregate.TEAM_DINNER).toEqual({ count: 2, totalKrw: 130000 });
    expect(data.categoryAggregate.PERSONAL_SNACK.count).toBe(0);
    // 회식 참석자 누락 1건만
    expect(data.missingEvidence).toHaveLength(1);
    expect(data.missingEvidence[0].reason).toBe("참석자 명단 누락");
    // 카테고리 필터 시 온라인 구매는 합류하지 않음
    expect(data.unreceivedPurchases).toHaveLength(0);
  });

  it("⑥ 기간 필터: 다른 달(2026-05)을 조회하면 그 달 내역만 집계된다", async () => {
    await seedStandard();
    const data = await getSettlementData({ yearMonth: "2026-05" });

    // 5월엔 u1 개인 6000 한 건만
    expect(data.categoryAggregate.PERSONAL_SNACK).toEqual({ count: 1, totalKrw: 6000 });
    expect(data.categoryAggregate.TEAM_DINNER.count).toBe(0);
    expect(data.duplicateGroups).toHaveLength(0);
    expect(data.unreceivedPurchases).toHaveLength(0);
  });
});
