import { describe, it, expect } from "vitest";
import {
  MONTHLY_GRANT_KRW,
  computePersonalBalance,
  exceedsBalance,
  type LedgerEntry,
} from "@/lib/domain/personal-snack";

// AC1/AC2/AC5 계산 정합성을 고정하는 단위 테스트 (architecture/testing-strategy.md).
// DB·파일 IO 없음 — Vitest 단독 실행.

describe("computePersonalBalance — 잔액 = 거래내역 합 (당월 GRANT/CARRYOVER/INITIAL_PRORATE 없으면 fallback)", () => {
  it("빈 ledger → balance=20000, granted=20000, spent=0, usedFallback=true", () => {
    const result = computePersonalBalance([]);
    expect(result).toEqual({
      balanceKrw: 20_000,
      grantedKrw: 20_000,
      spentKrw: 0,
      usedFallback: true,
    });
    // 기본 월지급 상수 자체도 명시적으로 고정 (규정 3.2조 기준값).
    expect(MONTHLY_GRANT_KRW).toBe(20_000);
  });

  it("SPEND 1건(-5,000) → balance=15000, granted=20000, spent=5000, usedFallback=true", () => {
    const entries: LedgerEntry[] = [{ type: "SPEND", amount: -5_000 }];
    expect(computePersonalBalance(entries)).toEqual({
      balanceKrw: 15_000,
      grantedKrw: 20_000,
      spentKrw: 5_000,
      usedFallback: true,
    });
  });

  it("SPEND 다수(-3000, -7000) → balance=10000, spent=10000, usedFallback=true", () => {
    const entries: LedgerEntry[] = [
      { type: "SPEND", amount: -3_000 },
      { type: "SPEND", amount: -7_000 },
    ];
    expect(computePersonalBalance(entries)).toEqual({
      balanceKrw: 10_000,
      grantedKrw: 20_000,
      spentKrw: 10_000,
      usedFallback: true,
    });
  });

  it("실제 GRANT(+20000) + SPEND(-5000) → balance=15000, granted=20000, spent=5000, usedFallback=false", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "SPEND", amount: -5_000 },
    ];
    expect(computePersonalBalance(entries)).toEqual({
      balanceKrw: 15_000,
      grantedKrw: 20_000,
      spentKrw: 5_000,
      usedFallback: false,
    });
  });

  it("INITIAL_PRORATE(+13000) + SPEND(-2000) → balance=11000, granted=13000, spent=2000, usedFallback=false (Story 2.3 도착 후 시나리오)", () => {
    const entries: LedgerEntry[] = [
      { type: "INITIAL_PRORATE", amount: 13_000 },
      { type: "SPEND", amount: -2_000 },
    ];
    expect(computePersonalBalance(entries)).toEqual({
      balanceKrw: 11_000,
      grantedKrw: 13_000,
      spentKrw: 2_000,
      usedFallback: false,
    });
  });
});

describe("exceedsBalance — 초과 시 true, 같거나 작으면 false (전액 사용 통과)", () => {
  it("초과는 true", () => {
    expect(exceedsBalance(15_000, 20_000)).toBe(true);
  });

  it("같으면 통과(false)", () => {
    expect(exceedsBalance(15_000, 15_000)).toBe(false);
  });

  it("미만은 통과(false)", () => {
    expect(exceedsBalance(15_000, 1_000)).toBe(false);
  });
});
