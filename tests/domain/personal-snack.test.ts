import { describe, it, expect } from "vitest";
import {
  MONTHLY_GRANT_KRW,
  computePersonalBalance,
  computeRefundableAmount,
  computeReturnRefund,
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
      reservedKrw: 0,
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
      reservedKrw: 0,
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
      reservedKrw: 0,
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
      reservedKrw: 0,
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
      reservedKrw: 0,
      usedFallback: false,
    });
  });
});

// ─── Story 4.1: 예약(RESERVE/RESERVE_RELEASE) — 표시용 reservedKrw 가산 ─────
// balanceKrw 는 RESERVE 가 이미 ledgerSum 에 들어가 자동 차감되고, reservedKrw 는
// 보류 중 합계(표시용). grantedKrw·spentKrw 는 RESERVE 미포함(불변).
describe("computePersonalBalance — reservedKrw (Story 4.1 예약 표시·잔액 차감)", () => {
  it("RESERVE 없음 → reservedKrw=0 (회귀)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "SPEND", amount: -5_000 },
    ];
    expect(computePersonalBalance(entries).reservedKrw).toBe(0);
  });

  it("GRANT+20000 / RESERVE-5000 → reservedKrw=5000, balanceKrw=15000 (가용은 예약 차감)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "RESERVE", amount: -5_000 },
    ];
    const r = computePersonalBalance(entries);
    expect(r.reservedKrw).toBe(5_000);
    expect(r.balanceKrw).toBe(15_000);
  });

  it("GRANT+20000 / RESERVE-5000 / RESERVE_RELEASE+5000 → reservedKrw=0, balanceKrw=20000 (취소 복원)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "RESERVE", amount: -5_000 },
      { type: "RESERVE_RELEASE", amount: 5_000 },
    ];
    const r = computePersonalBalance(entries);
    expect(r.reservedKrw).toBe(0);
    expect(r.balanceKrw).toBe(20_000);
  });

  it("다중 예약 RESERVE-3000 / RESERVE-2000 → reservedKrw=5000", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "RESERVE", amount: -3_000 },
      { type: "RESERVE", amount: -2_000 },
    ];
    expect(computePersonalBalance(entries).reservedKrw).toBe(5_000);
  });

  it("RESERVE 가 끼어도 grantedKrw·spentKrw 는 RESERVE 미포함(불변)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "SPEND", amount: -4_000 },
      { type: "RESERVE", amount: -6_000 },
    ];
    const r = computePersonalBalance(entries);
    expect(r.grantedKrw).toBe(20_000); // RESERVE 미포함
    expect(r.spentKrw).toBe(4_000); // RESERVE 미포함
    expect(r.reservedKrw).toBe(6_000);
    expect(r.balanceKrw).toBe(10_000); // 20000 - 4000 - 6000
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

// ─── Story 2.6: 환불 금액 검증 & REFUND 잔액 복원 정합성 ─────────────────
describe("computeRefundableAmount — 환불 금액 정수·범위 검증 (Story 2.6 AC1·AC5)", () => {
  it("(a) 전액 환불 — { originalAmount:5000, refundAmount:5000 } → ok", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 5_000 })).toEqual({
      ok: true,
    });
  });

  it("(b) 부분 환불 — { originalAmount:5000, refundAmount:3000 } → ok", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 3_000 })).toEqual({
      ok: true,
    });
  });

  it("(c) 최소 1원 환불 — { originalAmount:5000, refundAmount:1 } → ok", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 1 })).toEqual({
      ok: true,
    });
  });

  it("(d) 0원 거부 — { originalAmount:5000, refundAmount:0 } → 1원 이상 메시지", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 0 })).toEqual({
      ok: false,
      reason: "환불 금액은 1원 이상이어야 합니다.",
    });
  });

  it("(e) 음수 거부 — { originalAmount:5000, refundAmount:-100 } → 1원 이상 메시지", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: -100 })).toEqual({
      ok: false,
      reason: "환불 금액은 1원 이상이어야 합니다.",
    });
  });

  it("(f) 초과 거부 — { originalAmount:5000, refundAmount:5001 } → 초과 메시지", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 5_001 })).toEqual({
      ok: false,
      reason: "환불 금액은 원 결제 금액을 초과할 수 없습니다.",
    });
  });

  it("(g) 소수 거부 — { originalAmount:5000, refundAmount:1234.5 } → 정수 메시지", () => {
    expect(computeRefundableAmount({ originalAmount: 5_000, refundAmount: 1_234.5 })).toEqual({
      ok: false,
      reason: "환불 금액은 정수(원)만 입력하세요.",
    });
  });

  it("(h) 오염 입력 — { originalAmount:0, refundAmount:0 } → RangeError", () => {
    expect(() =>
      computeRefundableAmount({ originalAmount: 0, refundAmount: 0 }),
    ).toThrow(RangeError);
  });
});

describe("computePersonalBalance — REFUND 회귀 (Story 2.6 AC2 잔액 복원 정합성)", () => {
  it("(i) GRANT+20000 / SPEND-5000 / REFUND+3000 → balance=18000 (부분 환불 복원)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "SPEND", amount: -5_000 },
      { type: "REFUND", amount: 3_000 },
    ];
    expect(computePersonalBalance(entries).balanceKrw).toBe(18_000);
  });

  it("(j) GRANT+20000 / SPEND-5000 / REFUND+5000 → balance=20000 (전액 환불 시 지급 시점 복원)", () => {
    const entries: LedgerEntry[] = [
      { type: "GRANT", amount: 20_000 },
      { type: "SPEND", amount: -5_000 },
      { type: "REFUND", amount: 5_000 },
    ];
    expect(computePersonalBalance(entries).balanceKrw).toBe(20_000);
  });
});

// ─── Story 4.4: computeReturnRefund — 반품 복원 금액(교차월 한도) ──────
// 핵심: refund 는 항상 원결제 전액(= REFUND 원장 금액), expired 는 한도 초과분(= EXPIRE 절댓값).
// 잔액 순증가 = refund − expired. 이중 차감 금지(C1).
describe("computeReturnRefund — 교차월 한도 처리(refund=전액, expired=초과분)", () => {
  it("(a) 같은 달 반품 → 전액 복원·소멸 0", () => {
    const r = computeReturnRefund({
      spentAmount: 5_000,
      originalYearMonth: "2026-06",
      currentYearMonth: "2026-06",
      currentBalanceKrw: 35_000,
    });
    expect(r).toEqual({ refund: 5_000, expired: 0, yearMonth: "2026-06" });
  });

  it("(b) 교차월·한도 내(현재 20000 + 5000 = 25000 ≤ 40000) → 전액 복원·소멸 0", () => {
    const r = computeReturnRefund({
      spentAmount: 5_000,
      originalYearMonth: "2026-05",
      currentYearMonth: "2026-06",
      currentBalanceKrw: 20_000,
    });
    expect(r).toEqual({ refund: 5_000, expired: 0, yearMonth: "2026-06" });
    expect(r.refund - r.expired).toBe(5_000); // 순증가
  });

  it("(c) 교차월·한도 초과(현재 38000 + 5000 = 43000 → 초과 3000) → refund 전액·expired 3000", () => {
    const r = computeReturnRefund({
      spentAmount: 5_000,
      originalYearMonth: "2026-05",
      currentYearMonth: "2026-06",
      currentBalanceKrw: 38_000,
    });
    expect(r).toEqual({ refund: 5_000, expired: 3_000, yearMonth: "2026-06" });
    expect(r.refund - r.expired).toBe(2_000); // 순증가 2000 → 잔액 40000
  });

  it("(d) 교차월·잔여 한도 0(현재 40000 + 5000 = 45000 → 초과 5000) → refund 전액·expired 전액·순증가 0", () => {
    const r = computeReturnRefund({
      spentAmount: 5_000,
      originalYearMonth: "2026-05",
      currentYearMonth: "2026-06",
      currentBalanceKrw: 40_000,
    });
    expect(r).toEqual({ refund: 5_000, expired: 5_000, yearMonth: "2026-06" });
    expect(r.refund - r.expired).toBe(0); // 잔액 무변동(이중 차감 금지)
  });

  it("(e) spentAmount 0/음수/소수 → RangeError", () => {
    const base = {
      originalYearMonth: "2026-05",
      currentYearMonth: "2026-06",
      currentBalanceKrw: 0,
    };
    expect(() => computeReturnRefund({ ...base, spentAmount: 0 })).toThrow(
      RangeError,
    );
    expect(() => computeReturnRefund({ ...base, spentAmount: -5_000 })).toThrow(
      RangeError,
    );
    expect(() => computeReturnRefund({ ...base, spentAmount: 1.5 })).toThrow(
      RangeError,
    );
  });

  it("(e2) currentBalanceKrw 소수 → RangeError", () => {
    expect(() =>
      computeReturnRefund({
        spentAmount: 5_000,
        originalYearMonth: "2026-05",
        currentYearMonth: "2026-06",
        currentBalanceKrw: 1.5,
      }),
    ).toThrow(RangeError);
  });
});
