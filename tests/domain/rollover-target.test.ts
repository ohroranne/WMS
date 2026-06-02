import { describe, it, expect } from "vitest";
import {
  isEligibleForRollover,
  resolveRolloverYearMonths,
} from "@/lib/domain/rollover-target";

// Story 2.4 AC1/AC5 — 처리 대상 yearMonth · 처리 대상 직원 판정의 단위 테스트.
// KST 기준만 사용한다(NFR9). DB·세션 미의존 — Vitest 단독 실행.

describe("resolveRolloverYearMonths — 현재 KST 시각 → target/previous yearMonth", () => {
  it("정상 호출 시점 — 2026-07-01 00:05 KST → target=2026-07, previous=2026-06", () => {
    expect(
      resolveRolloverYearMonths(new Date("2026-07-01T00:05:00+09:00")),
    ).toEqual({
      targetYearMonth: "2026-07",
      previousYearMonth: "2026-06",
    });
  });

  it("연 경계 — 2026-01-01 00:05 KST → target=2026-01, previous=2025-12", () => {
    expect(
      resolveRolloverYearMonths(new Date("2026-01-01T00:05:00+09:00")),
    ).toEqual({
      targetYearMonth: "2026-01",
      previousYearMonth: "2025-12",
    });
  });

  it("관리자 재실행 — 7월 15일에 호출해도 target=2026-07 (그 달 처리 누락 보완 의도)", () => {
    expect(
      resolveRolloverYearMonths(new Date("2026-07-15T13:00:00+09:00")),
    ).toEqual({
      targetYearMonth: "2026-07",
      previousYearMonth: "2026-06",
    });
  });

  it("UTC 월 경계 교차 — UTC 2026-06-30 15:30 = KST 2026-07-01 00:30 → target=2026-07", () => {
    expect(
      resolveRolloverYearMonths(new Date("2026-06-30T15:30:00Z")),
    ).toEqual({
      targetYearMonth: "2026-07",
      previousYearMonth: "2026-06",
    });
  });
});

describe("isEligibleForRollover — ACTIVE + 입사월 < target 인지", () => {
  it("입사 2개월 전 ACTIVE 직원 → eligible", () => {
    expect(
      isEligibleForRollover({
        hireDate: new Date("2026-05-15T00:00:00+09:00"),
        status: "ACTIVE",
        targetYearMonth: "2026-07",
      }),
    ).toBe(true);
  });

  it("입사월 그 자체 → 제외 (INITIAL_PRORATE 가 책임 — AC1 의 입사월 분리)", () => {
    expect(
      isEligibleForRollover({
        hireDate: new Date("2026-07-12T00:00:00+09:00"),
        status: "ACTIVE",
        targetYearMonth: "2026-07",
      }),
    ).toBe(false);
  });

  it("미래 입사 → 제외", () => {
    expect(
      isEligibleForRollover({
        hireDate: new Date("2026-08-01T00:00:00+09:00"),
        status: "ACTIVE",
        targetYearMonth: "2026-07",
      }),
    ).toBe(false);
  });

  it("퇴사자(INACTIVE) → 제외", () => {
    expect(
      isEligibleForRollover({
        hireDate: new Date("2026-05-15T00:00:00+09:00"),
        status: "INACTIVE",
        targetYearMonth: "2026-07",
      }),
    ).toBe(false);
  });
});
