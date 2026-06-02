import { describe, it, expect } from "vitest";
import {
  PERSONAL_CAP_KRW,
  rolloverPersonalSnack,
} from "@/lib/domain/personal-snack";

// Story 2.4 AC2/AC4/AC11/AC12/AC13 — 매월 1일 자동 처리 계산 공식의 단위 테스트.
// architecture/testing-strategy.md L24~L35 의 두 예시값을 영구 락 + 추가 경계 케이스.
// DB·Date 미의존 — Vitest 단독 실행.

describe("rolloverPersonalSnack — 매월 1일 이월·신규지급·소멸 계산 (규정 3.2조)", () => {
  it("architecture 예시 1 — 전월 25,000 → 이월 25,000 + 지급 20,000 = 45,000, 한도 초과 5,000 소멸 → 잔액 40,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: 25_000 })).toEqual({
      carryover: 25_000,
      grant: 20_000,
      expired: 5_000,
      newBalance: 40_000,
    });
  });

  it("architecture 예시 2 — 전월 10,000 → 이월 10,000 + 지급 20,000 = 30,000, 소멸 없음 → 잔액 30,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: 10_000 })).toEqual({
      carryover: 10_000,
      grant: 20_000,
      expired: 0,
      newBalance: 30_000,
    });
  });

  it("전월 0 (미사용·시드 직원) → 이월 0 + 지급 20,000 → 잔액 20,000, 소멸 없음", () => {
    expect(rolloverPersonalSnack({ previousBalance: 0 })).toEqual({
      carryover: 0,
      grant: 20_000,
      expired: 0,
      newBalance: 20_000,
    });
  });

  it("한도 정확 도달 — 전월 20,000 → 이월 20,000 + 지급 20,000 = 40,000, 소멸 0, 잔액 40,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: 20_000 })).toEqual({
      carryover: 20_000,
      grant: 20_000,
      expired: 0,
      newBalance: 40_000,
    });
  });

  it("한도 초과 시작 — 전월 20,001 → 이월 20,001 + 지급 20,000 = 40,001, 소멸 1, 잔액 40,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: 20_001 })).toEqual({
      carryover: 20_001,
      grant: 20_000,
      expired: 1,
      newBalance: 40_000,
    });
  });

  it("최대 누적 — 전월 40,000 → 이월 40,000 + 지급 20,000 = 60,000, 한도 초과 20,000 소멸, 잔액 40,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: 40_000 })).toEqual({
      carryover: 40_000,
      grant: 20_000,
      expired: 20_000,
      newBalance: 40_000,
    });
  });

  it("음수 가드 — 전월 -5,000 → 이월 0 보정, 지급 20,000, 소멸 0, 잔액 20,000", () => {
    expect(rolloverPersonalSnack({ previousBalance: -5_000 })).toEqual({
      carryover: 0,
      grant: 20_000,
      expired: 0,
      newBalance: 20_000,
    });
  });

  it("소수점 거부 — RangeError throw (금액은 정수 KRW 만)", () => {
    expect(() =>
      rolloverPersonalSnack({ previousBalance: 12_345.6 }),
    ).toThrow(RangeError);
  });

  it("회계 항등식 — 임의 4 값 [0, 5000, 25000, 40000] 모두 carryover + grant - expired === newBalance", () => {
    for (const previousBalance of [0, 5_000, 25_000, 40_000]) {
      const { carryover, grant, expired, newBalance } = rolloverPersonalSnack({
        previousBalance,
      });
      expect(carryover + grant - expired).toBe(newBalance);
    }
    // PERSONAL_CAP_KRW 자체도 규정 기준값(40,000) 으로 영구 락.
    expect(PERSONAL_CAP_KRW).toBe(40_000);
  });
});
