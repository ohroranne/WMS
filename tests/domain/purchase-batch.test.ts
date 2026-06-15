import { describe, it, expect } from "vitest";
import {
  BATCH_STATUS_LABEL,
  WEEKDAY_LABEL,
  PURCHASE_MAX_AMOUNT_KRW,
  CUTOFF_TIME_RE,
  isValidActualAmount,
  isValidWeekday,
  isValidCutoffTime,
  nextCutoff,
  groupRequestsByRequester,
} from "@/lib/domain/purchase-batch";

// Story 4.2 — 정기 취합 도메인 순수 함수·상수 고정. DB·IO 없음.
// nextCutoff 는 고정 now 입력으로 결정적이며, 검증은 함수 자체 KST 산정과 일관되게 한다
// (달력 요일을 하드코딩하지 않고 now 에서 KST 요일을 도출해 기대값을 만든다).

// ─── KST 포맷 헬퍼 (테스트 전용) ─────────────────────────────────────
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};
function kstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
function kstHHMM(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
function kstWeekday(d: Date): number {
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    weekday: "short",
  }).format(d);
  return WEEKDAY_INDEX[short];
}

describe("nextCutoff — 다음 마감 시각 산정 (KST, 결정적)", () => {
  it("(a) 오늘이 마감 요일·마감 전 → 오늘 cutoffTime", () => {
    const now = new Date("2026-06-11T09:00:00+09:00"); // 11:00 마감 전
    const dow = kstWeekday(now);
    const result = nextCutoff({ now, weekday: dow, cutoffTime: "11:00" });
    expect(kstYmd(result)).toBe("2026-06-11");
    expect(kstHHMM(result)).toBe("11:00");
    expect(kstWeekday(result)).toBe(dow);
  });

  it("(b) 오늘이 마감 요일·마감 후 → 다음 주 같은 요일", () => {
    const now = new Date("2026-06-11T15:00:00+09:00"); // 11:00 마감 후
    const dow = kstWeekday(now);
    const result = nextCutoff({ now, weekday: dow, cutoffTime: "11:00" });
    expect(kstYmd(result)).toBe("2026-06-18"); // +7일
    expect(kstWeekday(result)).toBe(dow);
    expect(kstHHMM(result)).toBe("11:00");
  });

  it("(c) 다른 요일 → 가장 가까운 해당 요일", () => {
    const now = new Date("2026-06-11T09:00:00+09:00");
    const dow = kstWeekday(now);
    const target = (dow + 2) % 7; // 이틀 뒤 요일
    const result = nextCutoff({ now, weekday: target, cutoffTime: "11:00" });
    expect(kstWeekday(result)).toBe(target);
    expect(kstYmd(result)).toBe("2026-06-13"); // +2일
    expect(kstHHMM(result)).toBe("11:00");
  });

  it("(d) 반환 시각의 KST 시:분이 cutoffTime 과 일치", () => {
    const now = new Date("2026-06-11T09:00:00+09:00");
    const dow = kstWeekday(now);
    const result = nextCutoff({ now, weekday: dow, cutoffTime: "14:30" });
    expect(kstHHMM(result)).toBe("14:30");
  });

  it("잘못된 입력은 RangeError", () => {
    const now = new Date("2026-06-11T09:00:00+09:00");
    expect(() => nextCutoff({ now, weekday: 7, cutoffTime: "11:00" })).toThrow(
      RangeError,
    );
    expect(() => nextCutoff({ now, weekday: 1, cutoffTime: "25:00" })).toThrow(
      RangeError,
    );
    expect(() =>
      nextCutoff({ now: new Date("invalid"), weekday: 1, cutoffTime: "11:00" }),
    ).toThrow(RangeError);
  });
});

describe("groupRequestsByRequester — 신청자별 그룹·소계 (AC2)", () => {
  const items = [
    { id: "r1", requesterId: "u1", estimatedAmount: 5000, requester: { name: "직원A" } },
    { id: "r2", requesterId: "u2", estimatedAmount: 3000, requester: { name: "직원B" } },
    { id: "r3", requesterId: "u1", estimatedAmount: 2000, requester: { name: "직원A" } },
  ];

  it("2명·3건 → 2그룹, 각 소계 정확", () => {
    const groups = groupRequestsByRequester(items);
    expect(groups).toHaveLength(2);

    const a = groups.find((g) => g.requesterId === "u1");
    expect(a).toBeDefined();
    expect(a?.requesterName).toBe("직원A");
    expect(a?.requests).toHaveLength(2);
    expect(a?.subtotalEstimated).toBe(7000);

    const b = groups.find((g) => g.requesterId === "u2");
    expect(b?.requests).toHaveLength(1);
    expect(b?.subtotalEstimated).toBe(3000);
  });

  it("빈 입력 → 빈 배열", () => {
    expect(groupRequestsByRequester([])).toEqual([]);
  });

  it("입력 순서를 보존한다(첫 등장 순)", () => {
    const groups = groupRequestsByRequester(items);
    expect(groups.map((g) => g.requesterId)).toEqual(["u1", "u2"]);
  });
});

describe("라벨·검증 상수", () => {
  it("BATCH_STATUS_LABEL — PAID·CARRIED_OVER 한국어 매핑", () => {
    expect(BATCH_STATUS_LABEL).toEqual({
      PAID: "결제완료",
      CARRIED_OVER: "이월됨",
    });
  });

  it("WEEKDAY_LABEL — 일~토 7개", () => {
    expect(WEEKDAY_LABEL).toEqual(["일", "월", "화", "수", "목", "금", "토"]);
  });

  it("isValidActualAmount — 0·음수·초과 false, 정상 true", () => {
    expect(isValidActualAmount(0)).toBe(false);
    expect(isValidActualAmount(-1)).toBe(false);
    expect(isValidActualAmount(1.5)).toBe(false);
    expect(isValidActualAmount(PURCHASE_MAX_AMOUNT_KRW + 1)).toBe(false);
    expect(isValidActualAmount(1)).toBe(true);
    expect(isValidActualAmount(5000)).toBe(true);
    expect(isValidActualAmount(PURCHASE_MAX_AMOUNT_KRW)).toBe(true);
  });

  it("isValidWeekday — 0~6 true, 그 외 false", () => {
    expect(isValidWeekday(0)).toBe(true);
    expect(isValidWeekday(6)).toBe(true);
    expect(isValidWeekday(7)).toBe(false);
    expect(isValidWeekday(-1)).toBe(false);
    expect(isValidWeekday(1.5)).toBe(false);
  });

  it("isValidCutoffTime / CUTOFF_TIME_RE — HH:MM 형식만 true", () => {
    expect(isValidCutoffTime("00:00")).toBe(true);
    expect(isValidCutoffTime("23:59")).toBe(true);
    expect(isValidCutoffTime("11:00")).toBe(true);
    expect(isValidCutoffTime("24:00")).toBe(false);
    expect(isValidCutoffTime("9:00")).toBe(false);
    expect(isValidCutoffTime("11:60")).toBe(false);
    expect(CUTOFF_TIME_RE.test("14:30")).toBe(true);
  });
});
