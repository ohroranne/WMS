// 입사일 기반 개인 간식비 일할계산 순수 함수 (Story 2.3).
// 규정 7.1조 / PRD FR9 — 입사월 지급액은 입사일 포함 일수 비례, 100원 단위 절상.
// DB·파일 IO·Date 미의존. (architecture/coding-standards.md "계산은 도메인 함수로")

import { MONTHLY_GRANT_KRW } from "./personal-snack";

// 입사월 개인 간식비 일할계산.
// 공식: ceil100(MONTHLY_GRANT_KRW × applicableDays / daysInMonth)
//   applicableDays = daysInMonth - hireDay + 1   // 입사일 포함 (규정 7.1조·PRD FR9 일치)
//
// 입력:
//   hireDay     : 입사 일자 (1~31)
//   daysInMonth : 그 달의 총일수 (28/29/30/31)
//
// 반환값은 100원 단위 절상된 정수 KRW.
//
// 경계:
//   - hireDay 가 1 이면 applicableDays = daysInMonth → 결과 = MONTHLY_GRANT_KRW (절상 영향 없음)
//   - hireDay 가 daysInMonth 와 같으면 applicableDays = 1 → 최소 1일분
//   - hireDay > daysInMonth 또는 < 1 은 입력 오류 — RangeError throw
//   - daysInMonth 가 28~31 범위 외도 RangeError throw
export function prorateOnHire(input: {
  hireDay: number;
  daysInMonth: number;
}): number {
  const { hireDay, daysInMonth } = input;
  if (
    !Number.isInteger(daysInMonth) ||
    daysInMonth < 28 ||
    daysInMonth > 31
  ) {
    throw new RangeError("daysInMonth 는 28~31 사이의 정수여야 합니다.");
  }
  if (
    !Number.isInteger(hireDay) ||
    hireDay < 1 ||
    hireDay > daysInMonth
  ) {
    throw new RangeError("hireDay 는 1~daysInMonth 사이의 정수여야 합니다.");
  }
  const applicableDays = daysInMonth - hireDay + 1;
  const raw = (MONTHLY_GRANT_KRW * applicableDays) / daysInMonth;
  return ceil100(raw);
}

// 100원 단위 절상(규정 7.1조). 정수 연산만 사용 — Float 누적 오차 회피.
// 예: 13225 → 13300, 12900 → 12900, 12901 → 13000, 0 → 0.
export function ceil100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

// KST 기준의 (yearMonth, 입사 일자, 그달 총일수) 를 한 번에 추출.
//
// hireDate 는 createEmployee/updateEmployee 가 `new Date("YYYY-MM-DDT00:00:00+09:00")` 로 저장한
// KST 자정 Date 다. 같은 Date 객체를 KST 로 다시 포맷하면 정확히 원래 YYYY-MM-DD 가 돌아온다.
//
// daysInMonth 는 그레고리력 자체의 월 일수이므로 KST 무관:
// `new Date(Date.UTC(year, month, 0)).getUTCDate()` — month 가 1-indexed 일 때
// 그 달의 마지막 일을 반환하는 표준 트릭 (2월은 윤년 자동 처리).
//
// 경계:
//   - 입력 Date 가 Invalid (Number.isNaN(getTime())) 면 RangeError.
//   - 그 외 모든 정상 Date 는 (yearMonth, 1~31, 28~31) 트리플을 반환.
export function getHireMonthInfoKst(hireDate: Date): {
  yearMonth: string; // "2026-06"
  hireDay: number; // 1~31
  daysInMonth: number; // 28~31
} {
  if (!(hireDate instanceof Date) || Number.isNaN(hireDate.getTime())) {
    throw new RangeError("hireDate 는 유효한 Date 여야 합니다.");
  }
  // KST 기준 YYYY-MM-DD 추출 (Story 1.5 kstYmd / expense.ts toYearMonthDayKst 와 동일 패턴).
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(hireDate); // "2026-06-12"
  const [yearStr, monthStr, dayStr] = ymd.split("-");
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10); // 1~12
  const hireDay = Number.parseInt(dayStr, 10); // 1~31
  const yearMonth = `${yearStr}-${monthStr}`; // "2026-06"
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate(); // 28~31
  return { yearMonth, hireDay, daysInMonth };
}
