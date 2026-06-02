// 개인 간식비 잔액 계산 순수 함수 (Story 2.2).
// DB·파일 IO 없음 — 입력→출력만 검증한다. (architecture/coding-standards.md)
// 잔액은 PersonalLedger 거래내역(부호 있음) 의 합으로 산출하며 잔액 컬럼을 두지 않는다.

export const MONTHLY_GRANT_KRW = 20_000;

// PersonalLedger 의 한 행에서 잔액 계산에 필요한 두 필드만 받는다.
// Prisma LedgerType 과 호환되는 문자열 union — 도메인 함수가 인프라(Prisma) 에 의존하지 않게 자체 정의.
export type LedgerEntry = {
  type:
    | "GRANT"
    | "CARRYOVER"
    | "EXPIRE"
    | "SPEND"
    | "REFUND"
    | "RESERVE"
    | "RESERVE_RELEASE"
    | "INITIAL_PRORATE";
  amount: number; // 부호 있음 — SPEND/EXPIRE/RESERVE 는 음수
};

export type PersonalBalance = {
  balanceKrw: number;
  grantedKrw: number; // 표시용 — fallback 또는 실제 GRANT/CARRYOVER/INITIAL_PRORATE 합
  spentKrw: number; // 표시용 — SPEND 합의 절댓값
  usedFallback: boolean;
};

// 단일 직원·단일 yearMonth 의 PersonalLedger 행들로 가용 잔액을 계산한다.
// fallback: 당월 GRANT/CARRYOVER/INITIAL_PRORATE 가 한 건도 없으면 기본 월지급 20,000 을 가산.
// Story 2.3(입사일 일할) / 2.4(매월 1일 GRANT) 가 도착해 위 행이 생기기 시작하면 fallback 은 자연 비활성화된다.
export function computePersonalBalance(
  entries: readonly LedgerEntry[],
): PersonalBalance {
  let grantedActual = 0; // GRANT + CARRYOVER + INITIAL_PRORATE 합
  let spent = 0; // SPEND 합의 절댓값
  let ledgerSum = 0; // entries.amount 합 (부호 그대로)

  for (const entry of entries) {
    ledgerSum += entry.amount;
    if (
      entry.type === "GRANT" ||
      entry.type === "CARRYOVER" ||
      entry.type === "INITIAL_PRORATE"
    ) {
      grantedActual += entry.amount;
    } else if (entry.type === "SPEND") {
      spent += Math.abs(entry.amount);
    }
  }

  const usedFallback = grantedActual === 0;

  return {
    balanceKrw: usedFallback ? ledgerSum + MONTHLY_GRANT_KRW : ledgerSum,
    grantedKrw: usedFallback ? MONTHLY_GRANT_KRW : grantedActual,
    spentKrw: spent,
    usedFallback,
  };
}

// 가용 잔액 초과 여부. 같으면(전액 사용) 통과.
export function exceedsBalance(
  balanceKrw: number,
  amountKrw: number,
): boolean {
  return amountKrw > balanceKrw;
}
