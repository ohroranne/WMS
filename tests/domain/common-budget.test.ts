import { describe, it, expect } from "vitest";
import {
  TEAM_DINNER_GRANT_PER_HEAD,
  COMMON_WELFARE_GRANT_PER_HEAD,
  TEAM_DINNER_CAP_PER_HEAD,
  computeCommonGrant,
  computeCommonBudgetBalance,
  exceedsCommonBudget,
  rolloverCommonBudget,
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

describe("rolloverCommonBudget — 매월 1일 이월·신규지급·소멸 (규정 4.6조·5.1조)", () => {
  it("(1) 회식비 소멸 발생: 전월 100,000·3명 → 40,000 소멸", () => {
    // projected 160,000(이월 100,000 + 지급 60,000), cap 120,000 → 40,000 소멸.
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 100_000,
        headcount: 3,
      }),
    ).toEqual({
      carryover: 100_000,
      grant: 60_000,
      expired: 40_000,
      newBalance: 120_000,
    });
  });

  it("(2) 회식비 소멸 없음: 전월 30,000·3명 → projected 90,000 < cap 120,000", () => {
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 30_000,
        headcount: 3,
      }),
    ).toEqual({
      carryover: 30_000,
      grant: 60_000,
      expired: 0,
      newBalance: 90_000,
    });
  });

  it("(3) 회식비 cap 정확 도달: 전월 60,000·3명 → projected == cap 120,000, 소멸 0", () => {
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 60_000,
        headcount: 3,
      }),
    ).toEqual({
      carryover: 60_000,
      grant: 60_000,
      expired: 0,
      newBalance: 120_000,
    });
  });

  it("(4) 회식비 cap 1원 초과(경계): 전월 60,001·3명 → 1원 소멸", () => {
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 60_001,
        headcount: 3,
      }),
    ).toEqual({
      carryover: 60_001,
      grant: 60_000,
      expired: 1,
      newBalance: 120_000,
    });
  });

  it("(5) 공용비 무한 누적(소멸 없음): 전월 500,000·5명 → 계속 누적", () => {
    expect(
      rolloverCommonBudget({
        category: "COMMON_WELFARE",
        previousBalance: 500_000,
        headcount: 5,
      }),
    ).toEqual({
      carryover: 500_000,
      grant: 50_000,
      expired: 0,
      newBalance: 550_000,
    });
  });

  it("(6) 공용비 대량 누적에도 EXPIRE 0: 전월 9,000,000·1명 → 소멸 0", () => {
    // 회식비라면 cap 40,000 초과로 대량 소멸했을 금액도 공용비는 한도 없음 → 0.
    const result = rolloverCommonBudget({
      category: "COMMON_WELFARE",
      previousBalance: 9_000_000,
      headcount: 1,
    });
    expect(result.expired).toBe(0);
    expect(result.newBalance).toBe(9_010_000);
  });

  it("(7) 전월 0(첫 달): 회식비 8명 → 이월 0·지급 160,000·소멸 0", () => {
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 0,
        headcount: 8,
      }),
    ).toEqual({
      carryover: 0,
      grant: 160_000,
      expired: 0,
      newBalance: 160_000,
    });
  });

  it("(8) 음수 잔액 가드: 전월 -5,000·3명 → carryover 0", () => {
    expect(
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: -5_000,
        headcount: 3,
      }),
    ).toEqual({
      carryover: 0,
      grant: 60_000,
      expired: 0,
      newBalance: 60_000,
    });
  });

  it("(9) 비정수/음수 입력 거부 → RangeError", () => {
    expect(() =>
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 12_345.6,
        headcount: 3,
      }),
    ).toThrow(RangeError);
    expect(() =>
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 10_000,
        headcount: -1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      rolloverCommonBudget({
        category: "TEAM_DINNER",
        previousBalance: 10_000,
        headcount: 2.5,
      }),
    ).toThrow(RangeError);
  });

  it("(10) 회계 항등식: 임의 입력에서 carryover + grant − expired === newBalance", () => {
    const samples = [
      { previousBalance: 0, headcount: 0 },
      { previousBalance: 17_000, headcount: 1 },
      { previousBalance: 250_000, headcount: 4 },
      { previousBalance: -9_999, headcount: 7 },
      { previousBalance: 1_234_567, headcount: 12 },
    ];
    for (const category of ["TEAM_DINNER", "COMMON_WELFARE"] as const) {
      for (const s of samples) {
        const r = rolloverCommonBudget({ category, ...s });
        expect(r.carryover + r.grant - r.expired).toBe(r.newBalance);
        // 공용비는 어떤 입력에서도 소멸이 없다(규정 5.1조).
        if (category === "COMMON_WELFARE") expect(r.expired).toBe(0);
      }
    }
    // cap 상수 자체도 명시적으로 고정(규정 4.6조 기준값).
    expect(TEAM_DINNER_CAP_PER_HEAD).toBe(40_000);
  });
});
