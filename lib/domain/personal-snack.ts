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
  reservedKrw: number; // 표시용 — 현재 보류(예약) 중 합계(RESERVE+RESERVE_RELEASE 합의 절댓값, 항상 ≥ 0). balanceKrw 는 이미 이 금액을 차감해 반영함.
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
  let reservedRaw = 0; // RESERVE(음수) + RESERVE_RELEASE(양수) 합 (net ≤ 0)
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
    } else if (entry.type === "RESERVE" || entry.type === "RESERVE_RELEASE") {
      reservedRaw += entry.amount;
    }
  }

  const usedFallback = grantedActual === 0;

  return {
    balanceKrw: usedFallback ? ledgerSum + MONTHLY_GRANT_KRW : ledgerSum,
    grantedKrw: usedFallback ? MONTHLY_GRANT_KRW : grantedActual,
    spentKrw: spent,
    reservedKrw: Math.max(0, -reservedRaw),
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

// ─── Story 2.4: 매월 1일 자동 처리 — 이월·신규지급·소멸 계산 ────────────
// 규정 3.2조 — 매월 1일 개인 간식비 이월·신규지급·누적한도 초과 소멸 계산.
// 순수 함수 — DB·Date 미의존. 한 직원·한 yearMonth 의 입력값만으로 결과가 결정된다.
//
// 공식:
//   carryover  = max(0, previousBalance)              // 음수 잔액 가드(비즈니스적으로 0 이상)
//   grant      = MONTHLY_GRANT_KRW                     // 20,000
//   projected  = carryover + grant
//   expired    = max(0, projected − PERSONAL_CAP_KRW)  // 한도 40,000 초과분
//   newBalance = projected − expired                  // 새 yearMonth 시작 잔액
export const PERSONAL_CAP_KRW = 40_000;

export function rolloverPersonalSnack(input: { previousBalance: number }): {
  carryover: number;
  grant: number;
  expired: number;
  newBalance: number;
} {
  const { previousBalance } = input;
  if (!Number.isInteger(previousBalance)) {
    throw new RangeError("previousBalance 는 정수여야 합니다.");
  }
  const carryover = Math.max(0, previousBalance);
  const grant = MONTHLY_GRANT_KRW;
  const projected = carryover + grant;
  const expired = Math.max(0, projected - PERSONAL_CAP_KRW);
  const newBalance = projected - expired;
  return { carryover, grant, expired, newBalance };
}

// ─── Story 2.5: 개인 대시보드 — 소멸 예정액 · 카운트다운 ──────────────
// 규정 3.2조 — 다음 1일 GRANT(+20,000) 추가 시 누적 한도(40,000) 초과분이 소멸.
// 입사월 사용자는 누적 한도 적용 대상이 아니므로(7.1조 / 2.3 AC2) 0 으로 처리.
//
// 공식:
//   isHireMonth === true  → 0 (입사월은 누적 한도 미적용)
//   isHireMonth === false → max(0, balanceKrw − MONTHLY_GRANT_KRW)
//                          = max(0, balanceKrw + 20000 − PERSONAL_CAP_KRW)
//                          = "다음 1일 자동 처리 시 한도 초과로 소멸할 금액"
export function computeExpiringSoon(input: {
  balanceKrw: number;
  isHireMonth: boolean;
}): number {
  const { balanceKrw, isHireMonth } = input;
  if (!Number.isInteger(balanceKrw)) {
    throw new RangeError("balanceKrw 는 정수여야 합니다.");
  }
  if (isHireMonth) return 0;
  const safeBalance = Math.max(0, balanceKrw);
  return Math.max(0, safeBalance - MONTHLY_GRANT_KRW);
}

// 다음달 1일 00:00 KST 까지 남은 "일수"(반올림). 같은 KST 일자 안에서는 동일 값.
// 6/30 23:59 KST → 1일 남음. 6/2 00:00 KST → 29일 남음(6월=30일). 7/1 00:00 KST → 31일 남음.
//
// 정의상 daysLeft 는 항상 1 이상 — 1일 KST 진입 시점에서는 그 다음달까지의 daysInMonth(28~31) 반환.
export function daysUntilNextRollover(now: Date): number {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError("now 는 유효한 Date 여야 합니다.");
  }
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // "2026-06-12"
  const [yStr, mStr] = ymd.split("-");
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10); // 1~12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextFirstIso = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+09:00`;
  const nextFirstMs = new Date(nextFirstIso).getTime();
  const todayKstIso = `${ymd}T00:00:00+09:00`;
  const todayKstMs = new Date(todayKstIso).getTime();
  const diffMs = nextFirstMs - todayKstMs;
  return Math.max(0, Math.round(diffMs / 86_400_000));
}

// 다음 1일 자동 처리 대상 yearMonth (KST 기준). RolloverCountdownCard 가 표시하는
// "다음 처리 예정일(YYYY-MM-01)" 의 단일 진실 — 페이지 컴포넌트에 KST 분해 로직을
// 인라인으로 작성하지 않게 하기 위한 헬퍼.
export function nextRolloverYearMonthKst(now: Date): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError("now 는 유효한 Date 여야 합니다.");
  }
  const ym = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).format(now); // "2026-06"
  const [yStr, mStr] = ym.split("-");
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10); // 1~12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
}

// ─── Story 2.6: 개인 간식비 환불 — 환불 가능 금액 검증 ─────────────────
// 규정 3.2조 — 환불·결제 취소는 잔액 복원. MVP 는 원 결제 1건당 환불 1회만 허용.
// (부분 환불 1회 가능, 추가 환불은 Story 2.1 신규 사용 등록 흐름으로 분리.)
//
// 공식:
//   유효 입력: originalAmount > 0 (정수) · 1 ≤ refundAmount ≤ originalAmount (정수)
//   반환: { ok: true } 또는 { ok: false, reason: <한국어 메시지> }
//
// 경계:
//   - originalAmount 가 정수 아님/음수/0 → RangeError (오염 데이터)
//   - refundAmount 가 정수 아님 → { ok: false, reason: "환불 금액은 정수(원)만 입력하세요." }
//   - refundAmount < 1 → { ok: false, reason: "환불 금액은 1원 이상이어야 합니다." }
//   - refundAmount > originalAmount → { ok: false, reason: "환불 금액은 원 결제 금액을 초과할 수 없습니다." }
//   - 그 외 → { ok: true }
export function computeRefundableAmount(input: {
  originalAmount: number;
  refundAmount: number;
}): { ok: true } | { ok: false; reason: string } {
  const { originalAmount, refundAmount } = input;
  if (!Number.isInteger(originalAmount) || originalAmount <= 0) {
    throw new RangeError("originalAmount 는 양의 정수여야 합니다.");
  }
  if (!Number.isInteger(refundAmount)) {
    return { ok: false, reason: "환불 금액은 정수(원)만 입력하세요." };
  }
  if (refundAmount < 1) {
    return { ok: false, reason: "환불 금액은 1원 이상이어야 합니다." };
  }
  if (refundAmount > originalAmount) {
    return { ok: false, reason: "환불 금액은 원 결제 금액을 초과할 수 없습니다." };
  }
  return { ok: true };
}

// ─── Story 4.4: 반품 복원 금액(교차월 한도 처리) ───────────────────
// 복원은 항상 현재(열린) 달에 반영(D3). REFUND 는 **항상 원 결제 전액**을 현재 달에
// 되돌리고, 교차월에 누적 한도(40,000)를 넘기는 초과분만 즉시 EXPIRE 로 소멸한다
// (매월 1일 이월의 CARRYOVER+GRANT → EXPIRE 와 동일 의미). 잔액 순증가 = refund − expired.
// ⚠️ refund 에 순액(min)을 적고 EXPIRE 까지 함께 빼면 잔액이 이중으로 깎인다(금지).
// 원 SPEND 월은 읽기만(과거 달 비침범).
export function computeReturnRefund(input: {
  spentAmount: number; // 원 SPEND 절댓값(양의 정수) — 복원 대상
  originalYearMonth: string; // 원 SPEND 가 기록된 월 "2026-05"
  currentYearMonth: string; // 반품 확정 시점 KST 월 "2026-06"
  currentBalanceKrw: number; // 현재(열린) 달 가용 잔액(복원 반영 전)
}): { refund: number; expired: number; yearMonth: string } {
  // refund = REFUND 원장 금액(= 원 결제 전액), expired = EXPIRE 원장 금액(한도 초과분).
  const { spentAmount, originalYearMonth, currentYearMonth, currentBalanceKrw } =
    input;
  if (!Number.isInteger(spentAmount) || spentAmount <= 0) {
    throw new RangeError("spentAmount 는 양의 정수여야 합니다.");
  }
  if (!Number.isInteger(currentBalanceKrw)) {
    throw new RangeError("currentBalanceKrw 는 정수여야 합니다.");
  }
  // 같은 달이면 그달 SPEND 를 되돌리는 것이라 캡을 넘길 수 없음 → 전액 복원·소멸 0.
  if (originalYearMonth === currentYearMonth) {
    return { refund: spentAmount, expired: 0, yearMonth: currentYearMonth };
  }
  // 교차월: 전액 복원 후 누적 한도(40,000) 초과분만 즉시 소멸.
  const projected = currentBalanceKrw + spentAmount;
  const expired = Math.max(0, projected - PERSONAL_CAP_KRW);
  return { refund: spentAmount, expired, yearMonth: currentYearMonth };
}
