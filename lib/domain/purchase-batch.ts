// 정기 취합 & 관리자 일괄 결제 도메인 (Story 4.2, 규정 3.4조).
// DB·파일 IO 없음 — 순수 상수·함수만. 시각은 KST 단일 기준(toYearMonthKst 와 동일 방식).
// (architecture/coding-standards.md — "계산은 도메인 함수로")

import { PURCHASE_MAX_AMOUNT_KRW } from "@/lib/domain/purchase-request";

export { PURCHASE_MAX_AMOUNT_KRW };

// 취합 일정 입력 검증 상수.
export const BATCH_WEEKDAY_MIN = 0; // 0=일요일
export const BATCH_WEEKDAY_MAX = 6; // 6=토요일
export const CUTOFF_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // "HH:MM" 24시간

// PurchaseBatch.status 와 호환되는 문자열 union(도메인이 Prisma 에 의존하지 않게 자체 정의).
export type PurchaseBatchStatusLiteral = "PAID" | "CARRIED_OVER";

export const BATCH_STATUS_LABEL: Record<PurchaseBatchStatusLiteral, string> = {
  PAID: "결제완료",
  CARRIED_OVER: "이월됨",
};

// 0=일 ~ 6=토 (Intl 의 KST 요일 인덱스와 동일 순서).
export const WEEKDAY_LABEL = ["일", "월", "화", "수", "목", "금", "토"] as const;

// 영어 요일 약어 → 0~6 인덱스 (KST 요일 산정용).
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const MS_PER_DAY = 86_400_000;

export function isValidWeekday(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= BATCH_WEEKDAY_MIN &&
    n <= BATCH_WEEKDAY_MAX
  );
}

export function isValidCutoffTime(s: unknown): s is string {
  return typeof s === "string" && CUTOFF_TIME_RE.test(s);
}

// 실제 결제액 검증 — 정수 1 ~ 상한.
export function isValidActualAmount(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= 1 &&
    n <= PURCHASE_MAX_AMOUNT_KRW
  );
}

// now(KST instant) 기준 다음 weekday 의 cutoffTime 시각을 KST 로 계산해 Date 로 반환.
// 오늘이 그 요일이고 아직 마감 전이면 오늘, 마감이 지났으면 다음 주 같은 요일.
// 순수 함수 — now 를 인자로 받고 Date.now() 를 쓰지 않는다. KST 는 DST 가 없어
// 하루 = 정확히 MS_PER_DAY 이므로 일 단위 가산이 벽시계 시:분을 보존한다.
export function nextCutoff(input: {
  now: Date;
  weekday: number;
  cutoffTime: string;
}): Date {
  const { now, weekday, cutoffTime } = input;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new RangeError("now 는 유효한 Date 여야 합니다.");
  }
  if (!isValidWeekday(weekday)) {
    throw new RangeError("weekday 는 0~6 정수여야 합니다.");
  }
  if (!isValidCutoffTime(cutoffTime)) {
    throw new RangeError('cutoffTime 은 "HH:MM" 형식이어야 합니다.');
  }

  // now 의 KST 날짜(YYYY-MM-DD)와 요일(0~6) 산정.
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const dowStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    weekday: "short",
  }).format(now);
  const dow = WEEKDAY_INDEX[dowStr];

  // 오늘의 cutoffTime(KST) 절대 시각.
  const todayCutoffMs = new Date(`${ymd}T${cutoffTime}:00+09:00`).getTime();

  let addDays = (weekday - dow + 7) % 7;
  if (addDays === 0 && now.getTime() >= todayCutoffMs) {
    addDays = 7; // 오늘이 마감 요일이지만 이미 마감 시각이 지남 → 다음 주
  }
  return new Date(todayCutoffMs + addDays * MS_PER_DAY);
}

// 신청자별 그룹핑 + 예상액 소계 (AC2 "신청자별 금액 구분"). 입력 순서를 보존.
export type GroupableRequest = {
  requesterId: string;
  estimatedAmount: number;
  requester: { name: string };
};

export type RequesterGroup<T> = {
  requesterId: string;
  requesterName: string;
  requests: T[];
  subtotalEstimated: number;
};

export function groupRequestsByRequester<T extends GroupableRequest>(
  items: readonly T[],
): RequesterGroup<T>[] {
  const groups = new Map<string, RequesterGroup<T>>();
  for (const item of items) {
    let group = groups.get(item.requesterId);
    if (!group) {
      group = {
        requesterId: item.requesterId,
        requesterName: item.requester.name,
        requests: [],
        subtotalEstimated: 0,
      };
      groups.set(item.requesterId, group);
    }
    group.requests.push(item);
    group.subtotalEstimated += item.estimatedAmount;
  }
  return [...groups.values()];
}
