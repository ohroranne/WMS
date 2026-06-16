import { describe, it, expect } from "vitest";
import {
  aggregateByCategory,
  aggregatePersonalByEmployee,
  findMissingEvidence,
  findUnreceivedPurchases,
  findDuplicateSuspects,
  duplicateKey,
  type SettlementExpense,
  type SettlementPurchase,
} from "@/lib/domain/settlement";

// 테스트용 SettlementExpense 빌더 — 기본값은 "정상 ACTIVE 개인 간식비, 증빙 있음".
function expense(over: Partial<SettlementExpense> = {}): SettlementExpense {
  return {
    id: "e1",
    payerId: "u1",
    payerName: "직원1",
    category: "PERSONAL_SNACK",
    amount: 10000,
    paidAt: new Date("2026-05-15T10:00:00+09:00"),
    merchant: "GS25",
    yearMonth: "2026-05",
    status: "ACTIVE",
    receiptCount: 1,
    attendeeCount: 0,
    dinnerRound: null,
    ...over,
  };
}

function purchase(over: Partial<SettlementPurchase> = {}): SettlementPurchase {
  return {
    id: "p1",
    requesterName: "직원1",
    itemName: "테스트 품목",
    itemUrl: "https://example.com/item",
    quantity: 1,
    estimatedAmount: 30000,
    status: "PURCHASED",
    paidYearMonth: "2026-05",
    ...over,
  };
}

describe("aggregateByCategory", () => {
  it("카테고리별 건수·합계를 ACTIVE 만 합산한다", () => {
    const result = aggregateByCategory([
      expense({ id: "a", category: "PERSONAL_SNACK", amount: 10000 }),
      expense({ id: "b", category: "PERSONAL_SNACK", amount: 5000 }),
      expense({ id: "c", category: "TEAM_DINNER", amount: 80000 }),
      expense({ id: "d", category: "COMMON_WELFARE", amount: 20000 }),
    ]);
    expect(result.PERSONAL_SNACK).toEqual({ count: 2, totalKrw: 15000 });
    expect(result.TEAM_DINNER).toEqual({ count: 1, totalKrw: 80000 });
    expect(result.COMMON_WELFARE).toEqual({ count: 1, totalKrw: 20000 });
  });

  it("VOID·REFUNDED 는 합계에서 제외한다", () => {
    const result = aggregateByCategory([
      expense({ id: "a", amount: 10000, status: "ACTIVE" }),
      expense({ id: "b", amount: 9999, status: "VOID" }),
      expense({ id: "c", amount: 8888, status: "REFUNDED" }),
    ]);
    expect(result.PERSONAL_SNACK).toEqual({ count: 1, totalKrw: 10000 });
  });

  it("빈 입력이어도 세 카테고리 키를 0 으로 모두 반환한다", () => {
    const result = aggregateByCategory([]);
    expect(result.PERSONAL_SNACK).toEqual({ count: 0, totalKrw: 0 });
    expect(result.TEAM_DINNER).toEqual({ count: 0, totalKrw: 0 });
    expect(result.COMMON_WELFARE).toEqual({ count: 0, totalKrw: 0 });
  });
});

describe("aggregatePersonalByEmployee", () => {
  const users = [
    { id: "u1", name: "직원1" },
    { id: "u2", name: "직원2" },
    { id: "u3", name: "직원3" },
  ];

  it("직원별 개인 간식비 사용액·건수를 집계하고 사용 0원 직원도 포함한다", () => {
    const rows = aggregatePersonalByEmployee(
      [
        expense({ id: "a", payerId: "u1", amount: 10000 }),
        expense({ id: "b", payerId: "u1", amount: 5000 }),
        expense({ id: "c", payerId: "u2", amount: 3000 }),
      ],
      users,
    );
    expect(rows).toContainEqual({
      userId: "u1",
      name: "직원1",
      usedKrw: 15000,
      count: 2,
    });
    expect(rows).toContainEqual({
      userId: "u2",
      name: "직원2",
      usedKrw: 3000,
      count: 1,
    });
    // 사용 내역 없는 직원3 도 0 으로 포함.
    expect(rows).toContainEqual({
      userId: "u3",
      name: "직원3",
      usedKrw: 0,
      count: 0,
    });
  });

  it("개인 간식비가 아닌 카테고리·VOID 는 직원 사용액에 넣지 않는다", () => {
    const rows = aggregatePersonalByEmployee(
      [
        expense({ id: "a", payerId: "u1", category: "TEAM_DINNER", amount: 80000 }),
        expense({ id: "b", payerId: "u1", amount: 10000, status: "VOID" }),
        expense({ id: "c", payerId: "u1", amount: 7000, status: "ACTIVE" }),
      ],
      users,
    );
    const u1 = rows.find((r) => r.userId === "u1");
    expect(u1).toEqual({ userId: "u1", name: "직원1", usedKrw: 7000, count: 1 });
  });
});

describe("findMissingEvidence", () => {
  it("개인·공용은 영수증이 없으면 '영수증 누락'으로 표시한다", () => {
    const missing = findMissingEvidence([
      expense({ id: "a", category: "PERSONAL_SNACK", receiptCount: 0, merchant: "GS25" }),
      expense({ id: "b", category: "COMMON_WELFARE", receiptCount: 0 }),
      expense({ id: "c", category: "PERSONAL_SNACK", receiptCount: 1 }),
    ]);
    expect(missing.map((m) => m.expenseId)).toEqual(["a", "b"]);
    expect(missing.every((m) => m.reason === "영수증 누락")).toBe(true);
    // 매장명도 함께 실려 내역보기 없이 식별 가능해야 한다.
    expect(missing.find((m) => m.expenseId === "a")?.merchant).toBe("GS25");
  });

  it("회식비는 영수증·참석자 명단을 각각 검사한다(둘 다 없으면 2건)", () => {
    const missing = findMissingEvidence([
      expense({
        id: "a",
        category: "TEAM_DINNER",
        receiptCount: 0,
        attendeeCount: 0,
      }),
    ]);
    expect(missing).toHaveLength(2);
    expect(missing.map((m) => m.reason).sort()).toEqual([
      "영수증 누락",
      "참석자 명단 누락",
    ]);
  });

  it("회식비 영수증은 있고 참석자만 없으면 '참석자 명단 누락'만 표시한다", () => {
    const missing = findMissingEvidence([
      expense({
        id: "a",
        category: "TEAM_DINNER",
        receiptCount: 1,
        attendeeCount: 0,
      }),
    ]);
    expect(missing).toHaveLength(1);
    expect(missing[0].reason).toBe("참석자 명단 누락");
  });

  it("VOID 내역은 누락 검사 대상이 아니다", () => {
    const missing = findMissingEvidence([
      expense({ id: "a", receiptCount: 0, status: "VOID" }),
    ]);
    expect(missing).toHaveLength(0);
  });
});

describe("findUnreceivedPurchases", () => {
  it("PURCHASED 만 '수령 미확인'으로 표시하고 다른 상태는 제외한다", () => {
    const result = findUnreceivedPurchases([
      purchase({ id: "a", status: "PURCHASED", itemName: "몽쉘" }),
      purchase({ id: "b", status: "RECEIVED" }),
      purchase({ id: "c", status: "RETURNED" }),
      purchase({ id: "d", status: "CANCELLED" }),
      purchase({ id: "e", status: "REQUESTED" }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      purchaseRequestId: "a",
      requesterName: "직원1",
      itemName: "몽쉘",
      estimatedAmount: 30000,
      paidYearMonth: "2026-05",
      reason: "수령 미확인",
    });
  });
});

describe("duplicateKey", () => {
  const base = {
    payerId: "u1",
    amount: 10000,
    paidAt: new Date("2026-05-15T10:00:00+09:00"),
    merchant: "GS25",
  };

  it("매장명 대소문자·앞뒤 공백·결제 시각 차이는 같은 키로 정규화한다", () => {
    const k1 = duplicateKey(base);
    const k2 = duplicateKey({
      ...base,
      merchant: "  gs25 ",
      paidAt: new Date("2026-05-15T23:30:00+09:00"), // 같은 KST 일자, 다른 시각
    });
    expect(k1).toBe(k2);
  });

  it("매장·금액·결제자·일자 중 하나라도 다르면 다른 키가 된다", () => {
    expect(duplicateKey(base)).not.toBe(
      duplicateKey({ ...base, merchant: "CU" }),
    );
    expect(duplicateKey(base)).not.toBe(
      duplicateKey({ ...base, amount: 10001 }),
    );
    expect(duplicateKey(base)).not.toBe(
      duplicateKey({ ...base, payerId: "u2" }),
    );
    expect(duplicateKey(base)).not.toBe(
      duplicateKey({
        ...base,
        paidAt: new Date("2026-05-16T10:00:00+09:00"),
      }),
    );
  });
});

describe("findDuplicateSuspects", () => {
  it("같은 결제자·금액·일자·매장 2건 이상을 한 그룹으로 묶는다", () => {
    const groups = findDuplicateSuspects([
      expense({ id: "a", payerId: "u1", amount: 10000, merchant: "GS25" }),
      expense({
        id: "b",
        payerId: "u1",
        amount: 10000,
        merchant: " gs25 ",
        paidAt: new Date("2026-05-15T20:00:00+09:00"),
      }),
      // 단독 건 — 그룹 아님
      expense({ id: "c", payerId: "u2", amount: 5000, merchant: "CU" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(2);
    expect(groups[0].payerId).toBe("u1");
    expect(groups[0].amount).toBe(10000);
    expect(groups[0].items.map((i) => i.expenseId).sort()).toEqual(["a", "b"]);
  });

  it("다른 매장은 분리하고 VOID 는 제외한다", () => {
    const groups = findDuplicateSuspects([
      expense({ id: "a", payerId: "u1", amount: 10000, merchant: "GS25" }),
      expense({ id: "b", payerId: "u1", amount: 10000, merchant: "CU" }),
      expense({
        id: "c",
        payerId: "u1",
        amount: 10000,
        merchant: "GS25",
        status: "VOID",
      }),
    ]);
    // a 와 c 는 같은 키지만 c 는 VOID → a 단독이라 그룹 없음. b 도 단독.
    expect(groups).toHaveLength(0);
  });
});
