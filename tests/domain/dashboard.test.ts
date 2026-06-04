import { describe, it, expect } from "vitest";
import {
  computeExpiringSoon,
  daysUntilNextRollover,
  nextRolloverYearMonthKst,
} from "@/lib/domain/personal-snack";

describe("computeExpiringSoon — 소멸 예정액 (규정 3.2조 · Story 2.5 AC2)", () => {
  it("입사월 사용자 — 잔액 무관 0 반환 (규정 7.1조)", () => {
    expect(computeExpiringSoon({ balanceKrw: 12700, isHireMonth: true })).toBe(0);
    expect(computeExpiringSoon({ balanceKrw: 40000, isHireMonth: true })).toBe(0);
  });
  it("잔액 0 → 0 (다음 1일에 20,000 GRANT → 한도 미달)", () => {
    expect(computeExpiringSoon({ balanceKrw: 0, isHireMonth: false })).toBe(0);
  });
  it("잔액 20,000 (한도까지 정확히 GRANT 1번 분) → 0", () => {
    expect(computeExpiringSoon({ balanceKrw: 20000, isHireMonth: false })).toBe(0);
  });
  it("잔액 20,001 → 1원 소멸 예정(한도 경계)", () => {
    expect(computeExpiringSoon({ balanceKrw: 20001, isHireMonth: false })).toBe(1);
  });
  it("잔액 25,000 → 5,000원 소멸 예정", () => {
    expect(computeExpiringSoon({ balanceKrw: 25000, isHireMonth: false })).toBe(5000);
  });
  it("잔액 40,000 (한도) → 20,000원 소멸 예정(최대)", () => {
    expect(computeExpiringSoon({ balanceKrw: 40000, isHireMonth: false })).toBe(20000);
  });
  it("음수 가드 — 잔액 -5,000 → 0 보정", () => {
    expect(computeExpiringSoon({ balanceKrw: -5000, isHireMonth: false })).toBe(0);
  });
  it("소수점 거부 — RangeError throw", () => {
    expect(() =>
      computeExpiringSoon({ balanceKrw: 12345.6, isHireMonth: false }),
    ).toThrow(RangeError);
  });
});

describe("daysUntilNextRollover — 다음달 1일 KST 까지 남은 일수 (Story 2.5 AC3)", () => {
  it("월 중반 — 2026-06-15 KST 12:00 → 16일 남음 (6월=30일)", () => {
    const t = new Date("2026-06-15T12:00:00+09:00");
    expect(daysUntilNextRollover(t)).toBe(16);
  });
  it("월 마지막날 — 2026-06-30 23:59 KST → 1일 남음", () => {
    const t = new Date("2026-06-30T23:59:00+09:00");
    expect(daysUntilNextRollover(t)).toBe(1);
  });
  it("월 첫날 정시 — 2026-07-01 00:00 KST → 31일 남음 (7월=31일, 0 분기 없음을 락)", () => {
    const t = new Date("2026-07-01T00:00:00+09:00");
    expect(daysUntilNextRollover(t)).toBe(31);
  });
  it("연 경계 — 2026-12-20 KST → 12일 남음 (12월=31일, 다음달=2027-01)", () => {
    const t = new Date("2026-12-20T09:00:00+09:00");
    expect(daysUntilNextRollover(t)).toBe(12);
  });
});

describe("nextRolloverYearMonthKst — 다음 처리 대상 yearMonth (Story 2.5 AC3)", () => {
  it("월 중반 — 2026-06-15 KST → '2026-07'", () => {
    const t = new Date("2026-06-15T12:00:00+09:00");
    expect(nextRolloverYearMonthKst(t)).toBe("2026-07");
  });
  it("연 경계 — 2026-12-20 KST → '2027-01'", () => {
    const t = new Date("2026-12-20T09:00:00+09:00");
    expect(nextRolloverYearMonthKst(t)).toBe("2027-01");
  });
  it("월 첫날 — 2026-07-01 KST 00:00 → '2026-08'", () => {
    const t = new Date("2026-07-01T00:00:00+09:00");
    expect(nextRolloverYearMonthKst(t)).toBe("2026-08");
  });
});
