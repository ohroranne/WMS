import { describe, it, expect } from "vitest";
import {
  ceil100,
  getHireMonthInfoKst,
  prorateOnHire,
} from "@/lib/domain/prorate";

// Story 2.3 AC1·AC5·AC9 계산 정합성을 고정하는 단위 테스트.
// 예시값은 architecture/testing-strategy.md 와
// architecture/business-rules-and-calculation-logic-규정-기반-핵심-로직.md 의 규정 예시 그대로.

describe("prorateOnHire — 입사월 일할계산 (입사일 포함, 100원 절상)", () => {
  it("architecture 예시 1 — 12일 입사(31일달) → 20일분 12903.225 → 13000", () => {
    // 20000 × 20/31 = 12903.225... → ceil100 → 13000
    expect(prorateOnHire({ hireDay: 12, daysInMonth: 31 })).toBe(13_000);
  });

  it("월초 입사(만월) — 1일 입사(30일달) → 20000 (절상 영향 없음)", () => {
    expect(prorateOnHire({ hireDay: 1, daysInMonth: 30 })).toBe(20_000);
  });

  it("월말 입사(최소 일수) — 31일 입사(31일달) → 1일분 645.16 → 700", () => {
    // 20000 × 1/31 = 645.16... → ceil100 → 700
    expect(prorateOnHire({ hireDay: 31, daysInMonth: 31 })).toBe(700);
  });

  it("2월 28일달 — 15일 입사 → 14일분 정확히 10000 (절상 영향 없음)", () => {
    // 20000 × 14/28 = 10000
    expect(prorateOnHire({ hireDay: 15, daysInMonth: 28 })).toBe(10_000);
  });

  it("2월 윤달(29일) — 15일 입사 → 15일분 10344.83 → 10400", () => {
    // 20000 × 15/29 = 10344.827... → ceil100 → 10400
    expect(prorateOnHire({ hireDay: 15, daysInMonth: 29 })).toBe(10_400);
  });

  it("30일달 — 12일 입사 → 19일분 12666.67 → 12700", () => {
    // 20000 × 19/30 = 12666.666... → ceil100 → 12700
    expect(prorateOnHire({ hireDay: 12, daysInMonth: 30 })).toBe(12_700);
  });

  it("입력 오류 — hireDay 0/32, daysInMonth 27/32 모두 RangeError", () => {
    expect(() => prorateOnHire({ hireDay: 0, daysInMonth: 31 })).toThrow(
      RangeError,
    );
    expect(() => prorateOnHire({ hireDay: 32, daysInMonth: 31 })).toThrow(
      RangeError,
    );
    expect(() => prorateOnHire({ hireDay: 15, daysInMonth: 27 })).toThrow(
      RangeError,
    );
    expect(() => prorateOnHire({ hireDay: 15, daysInMonth: 32 })).toThrow(
      RangeError,
    );
    // 정수 아닌 값도 RangeError
    expect(() => prorateOnHire({ hireDay: 1.5, daysInMonth: 31 })).toThrow(
      RangeError,
    );
    expect(() => prorateOnHire({ hireDay: 12, daysInMonth: 30.5 })).toThrow(
      RangeError,
    );
  });
});

describe("ceil100 — 100원 단위 절상", () => {
  it("규정 예시 — 13225 → 13300", () => {
    expect(ceil100(13_225)).toBe(13_300);
  });

  it("이미 100단위 — 12900 → 12900 (절상 영향 없음)", () => {
    expect(ceil100(12_900)).toBe(12_900);
  });

  it("1원만 초과 — 12901 → 13000", () => {
    expect(ceil100(12_901)).toBe(13_000);
  });

  it("0 → 0", () => {
    expect(ceil100(0)).toBe(0);
  });
});

describe("getHireMonthInfoKst — 입사 yearMonth·일자·총일수 추출 (KST 기준)", () => {
  it("2026-06-12 KST 자정 → yearMonth=2026-06, hireDay=12, daysInMonth=30", () => {
    const result = getHireMonthInfoKst(
      new Date("2026-06-12T00:00:00+09:00"),
    );
    expect(result).toEqual({
      yearMonth: "2026-06",
      hireDay: 12,
      daysInMonth: 30,
    });
  });

  it("2024-02-29 KST 자정 (윤달) → yearMonth=2024-02, hireDay=29, daysInMonth=29", () => {
    const result = getHireMonthInfoKst(
      new Date("2024-02-29T00:00:00+09:00"),
    );
    expect(result).toEqual({
      yearMonth: "2024-02",
      hireDay: 29,
      daysInMonth: 29,
    });
  });

  it("UTC 15:30 = KST 익일 00:30 (월 경계 교차) → 다음 달로 환산", () => {
    // 2026-06-30T15:30:00Z = 2026-07-01T00:30:00+09:00 (KST)
    const result = getHireMonthInfoKst(new Date("2026-06-30T15:30:00Z"));
    expect(result).toEqual({
      yearMonth: "2026-07",
      hireDay: 1,
      daysInMonth: 31,
    });
  });

  it("2026-12-31 KST 자정 → yearMonth=2026-12, hireDay=31, daysInMonth=31", () => {
    const result = getHireMonthInfoKst(
      new Date("2026-12-31T00:00:00+09:00"),
    );
    expect(result).toEqual({
      yearMonth: "2026-12",
      hireDay: 31,
      daysInMonth: 31,
    });
  });

  it("Invalid Date → RangeError", () => {
    expect(() => getHireMonthInfoKst(new Date("not-a-date"))).toThrow(
      RangeError,
    );
  });
});
