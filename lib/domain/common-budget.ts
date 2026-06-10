// 회식비·공용 복지비 공동 예산 계산 순수 함수 모음 (Story 3.1).
// DB·파일 IO 없음 — 입력→출력만 검증한다. (architecture/coding-standards.md "계산은 도메인 함수로")
// 잔액은 CommonBudgetLedger 거래내역(부호 있음) 의 합으로 산출하며 잔액 컬럼을 두지 않는다.
// 개인 간식비(personal-snack.ts) 와 완전 분리 — 회사 단위 공동 예산이므로 개인 귀속 없음(AC4).

// 규정 4.1조: 회식비 = 재직 인원 × 20,000원/월
export const TEAM_DINNER_GRANT_PER_HEAD = 20000 as const;
// 규정 5.1조: 공용 복지비 = 재직 인원 × 10,000원/월
export const COMMON_WELFARE_GRANT_PER_HEAD = 10000 as const;

export type CommonBudgetCategory = "TEAM_DINNER" | "COMMON_WELFARE";

// 산정: 카테고리별 인당 단가 × 재직 인원.
// headcount 가 음수·비정수면 RangeError throw(방어적 — 일어나선 안 되는 시그널).
export function computeCommonGrant(input: {
  category: CommonBudgetCategory;
  headcount: number;
}): number {
  if (!Number.isInteger(input.headcount) || input.headcount < 0) {
    throw new RangeError("headcount 는 0 이상의 정수여야 합니다.");
  }
  const perHead =
    input.category === "TEAM_DINNER"
      ? TEAM_DINNER_GRANT_PER_HEAD
      : COMMON_WELFARE_GRANT_PER_HEAD;
  return perHead * input.headcount;
}

// 잔액: 거래내역 amount 합 (PersonalLedger 의 computePersonalBalance 패턴 답습).
// SPEND/EXPIRE 는 음수 부호로 들어오므로 단순 합산만으로 차감이 자연 처리됨.
export function computeCommonBudgetBalance(
  entries: ReadonlyArray<{ amount: number }>,
): { balanceKrw: number } {
  let balanceKrw = 0;
  for (const entry of entries) {
    balanceKrw += entry.amount;
  }
  return { balanceKrw };
}

// 회식비 예산 초과 여부. true 면 "경고"(개인 간식비와 달리 차단 아님 — 규정 4.5조).
// amountKrw 가 가용 예산(balanceKrw) 을 넘으면 true.
export function exceedsCommonBudget(
  balanceKrw: number,
  amountKrw: number,
): boolean {
  return amountKrw > balanceKrw;
}
