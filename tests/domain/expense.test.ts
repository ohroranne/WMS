import { describe, it, expect } from "vitest";
import { parsePaidAtKst, toYearMonthKst } from "@/lib/domain/expense";

describe("parsePaidAtKst — YYYY-MM-DD → KST 자정 Date", () => {
  it("정상 입력은 KST 자정으로 파싱한다 (= UTC 전날 15:00)", () => {
    const d = parsePaidAtKst("2026-06-15");
    expect(d).not.toBeNull();
    // KST 2026-06-15 00:00 == UTC 2026-06-14 15:00
    expect(d!.toISOString()).toBe("2026-06-14T15:00:00.000Z");
  });

  it("범위 밖 월(13월)은 null", () => {
    expect(parsePaidAtKst("2026-13-01")).toBeNull();
  });

  it("빈 문자열은 null", () => {
    expect(parsePaidAtKst("")).toBeNull();
  });

  it("형식이 어긋난 입력은 null", () => {
    expect(parsePaidAtKst("2026/06/15")).toBeNull();
    expect(parsePaidAtKst("20260615")).toBeNull();
  });

  it("존재하지 않는 날짜(2월 30일)도 null", () => {
    expect(parsePaidAtKst("2026-02-30")).toBeNull();
  });
});

describe("toYearMonthKst — Date → KST 'YYYY-MM'", () => {
  it("KST 의 같은 달이면 그 달을 반환한다", () => {
    expect(toYearMonthKst(new Date("2026-06-15T23:30:00+09:00"))).toBe(
      "2026-06",
    );
  });

  it("UTC 기준 15:30 은 KST 익일 00:30 → 다음 달 경계 보호", () => {
    // 2026-06-30 15:30 UTC == 2026-07-01 00:30 KST
    expect(toYearMonthKst(new Date("2026-06-30T15:30:00Z"))).toBe("2026-07");
  });
});
