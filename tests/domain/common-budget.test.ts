import { describe, it, expect } from "vitest";
import {
  TEAM_DINNER_GRANT_PER_HEAD,
  COMMON_WELFARE_GRANT_PER_HEAD,
  computeCommonGrant,
  computeCommonBudgetBalance,
  exceedsCommonBudget,
} from "@/lib/domain/common-budget";

// AC1/AC6/AC7 계산 정합성을 고정하는 단위 테스트 (architecture/testing-strategy.md).
// DB·Date 의존 없음 — Vitest 단독 실행. 규정 4.1·5.1조 산정 공식 + 잔액 합산.

describe("computeCommonGrant — 재직 인원 × 인당 단가 (규정 4.1·5.1조)", () => {
  it("(a) 회식비 8명 → 160,000원 (규정 예시)", () => {
    expect(computeCommonGrant({ category: "TEAM_DINNER", headcount: 8 })).toBe(
      160_000,
    );
    // 인당 단가 상수 자체도 명시적으로 고정 (규정 기준값).
    expect(TEAM_DINNER_GRANT_PER_HEAD).toBe(20_000);
  });

  it("(b) 공용 복지비 8명 → 80,000원 (규정 예시)", () => {
    expect(
      computeCommonGrant({ category: "COMMON_WELFARE", headcount: 8 }),
    ).toBe(80_000);
    expect(COMMON_WELFARE_GRANT_PER_HEAD).toBe(10_000);
  });

  it("(c) 회식비 0명 → 0원 (경계)", () => {
    expect(computeCommonGrant({ category: "TEAM_DINNER", headcount: 0 })).toBe(
      0,
    );
  });

  it("(d) 공용 복지비 1명 → 10,000원 (경계)", () => {
    expect(
      computeCommonGrant({ category: "COMMON_WELFARE", headcount: 1 }),
    ).toBe(10_000);
  });

  it("(e) 음수 인원 → RangeError", () => {
    expect(() =>
      computeCommonGrant({ category: "TEAM_DINNER", headcount: -1 }),
    ).toThrow(RangeError);
  });

  it("(f) 소수 인원 → RangeError", () => {
    expect(() =>
      computeCommonGrant({ category: "TEAM_DINNER", headcount: 1.5 }),
    ).toThrow(RangeError);
  });
});

describe("computeCommonBudgetBalance — 거래내역 amount 합", () => {
  it("(g) GRANT + SPEND 2건 → 80,000원", () => {
    expect(
      computeCommonBudgetBalance([
        { amount: 160_000 },
        { amount: -50_000 },
        { amount: -30_000 },
      ]).balanceKrw,
    ).toBe(80_000);
  });

  it("(h) 빈 배열 → 0원", () => {
    expect(computeCommonBudgetBalance([]).balanceKrw).toBe(0);
  });
});

describe("exceedsCommonBudget — 회식비 예산 초과 판정 (규정 4.5조, 경고용)", () => {
  it("(i) 가용 160,000 · 사용 200,000 → true (초과)", () => {
    expect(exceedsCommonBudget(160_000, 200_000)).toBe(true);
  });

  it("(j) 가용 160,000 · 사용 160,000 → false (같으면 통과, 경계)", () => {
    expect(exceedsCommonBudget(160_000, 160_000)).toBe(false);
  });

  it("(k) 잔액 0/음수에서도 양수 사용은 초과 → true", () => {
    expect(exceedsCommonBudget(0, 1)).toBe(true);
    expect(exceedsCommonBudget(-50_000, 1)).toBe(true);
  });
});
