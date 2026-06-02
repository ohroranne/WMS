// Story 2.4 — 매월 1일 자동 처리 대상 결정 함수들.
// "지금 어느 yearMonth 를 처리해야 하는가" + "어느 직원이 처리 대상인가(eligible)" 를
// 결정하는 순수 함수. DB·세션 미의존, 입력만으로 결과 결정.
//
// KST 기준만 사용한다(NFR9). prorate.ts 의 getHireMonthInfoKst 와 동일한 KST 변환 패턴.

// 1) 현재 KST 시각 → 처리 대상 yearMonth + previousMonth yearMonth.
//    cron 호출 시점이 "2026-07-01 00:05 KST" 면 targetYearMonth = "2026-07",
//    previousYearMonth = "2026-06". 1일이 아닌 다른 날짜에 호출(관리자 재실행) 해도
//    "그 시점 KST 기준 yearMonth" 를 처리한다 — 즉 2026-07-15 에 재실행하면 여전히
//    "2026-07" 을 처리(누락 보완 의도).
export function resolveRolloverYearMonths(now: Date): {
  targetYearMonth: string; // "2026-07"
  previousYearMonth: string; // "2026-06"
} {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError("now 는 유효한 Date 여야 합니다.");
  }
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // "2026-07-01"
  const [yStr, mStr] = ymd.split("-");
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10); // 1~12
  const targetYearMonth = `${yStr}-${mStr}`;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const previousYearMonth = `${prevYear}-${String(prevMonth).padStart(2, "0")}`;
  return { targetYearMonth, previousYearMonth };
}

// 2) "이 직원이 이번 처리 대상인가?" — ACTIVE + 입사월이 targetYearMonth 보다 과거.
//    입사 전(미래 입사) 또는 입사월 그 자체는 GRANT 안 함.
//    입사월은 Story 2.3 의 INITIAL_PRORATE 가 이미 잔액 역할 → AC1 의 자연 일치.
export function isEligibleForRollover(input: {
  hireDate: Date;
  status: "ACTIVE" | "INACTIVE";
  targetYearMonth: string;
}): boolean {
  if (input.status !== "ACTIVE") return false;
  if (
    !(input.hireDate instanceof Date) ||
    Number.isNaN(input.hireDate.getTime())
  ) {
    return false;
  }
  const hireYm = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).format(input.hireDate); // "2026-06"
  // hireYm < targetYearMonth → eligible. 같거나 미래면 제외.
  // 문자열 비교가 정확히 작동: "2026-06" < "2026-07" === true.
  return hireYm < input.targetYearMonth;
}
