// 온라인 구매 신청 도메인 — 상태 라벨·취소 가능 판정·입력 한도 (Story 4.1).
// 규정 3.4조(경영지원 결제 대행). DB·IO 없음 — 순수 상수·함수만.

export const PURCHASE_MAX_AMOUNT_KRW = 10_000_000; // 개인 간식비 등록과 동일 상한
export const PURCHASE_MAX_QUANTITY = 1_000;

// prisma PurchaseStatus 와 호환되는 문자열 union(도메인이 Prisma 에 의존하지 않게 자체 정의).
export type PurchaseRequestStatus =
  | "REQUESTED"
  | "BATCHED"
  | "PURCHASED"
  | "RECEIVED"
  | "RETURN_REQUESTED"
  | "CANCELLED"
  | "RETURNED";

export const PURCHASE_STATUS_LABEL: Record<PurchaseRequestStatus, string> = {
  REQUESTED: "신청됨",
  BATCHED: "취합됨",
  PURCHASED: "결제완료",
  RECEIVED: "수령확인",
  RETURN_REQUESTED: "반품요청",
  CANCELLED: "취소됨",
  RETURNED: "반품됨",
};

// 4.1 범위: 결제 전(REQUESTED)만 신청자가 취소 가능 → 예약 잔액 복원.
// BATCHED 이후(관리자 취합·결제 진입)는 취소 불가(Story 4.2/4.3 범위).
export function isCancellablePurchase(status: PurchaseRequestStatus): boolean {
  return status === "REQUESTED";
}

// Story 4.3 범위: 결제완료(PURCHASED)만 신청자가 수령 확인 가능 → RECEIVED.
// REQUESTED/BATCHED(결제 전)·RECEIVED(이미 수령)·CANCELLED/RETURNED(종단)는 불가.
export function isReceivablePurchase(status: PurchaseRequestStatus): boolean {
  return status === "PURCHASED";
}

// Story 4.4 — 반품 흐름 상태 판정(인라인 status 비교 금지).
// 신청자 반품 요청 진입: 결제완료·수령확인만.
export function canEmployeeRequestReturn(status: PurchaseRequestStatus): boolean {
  return status === "PURCHASED" || status === "RECEIVED";
}
// 관리자 반품 확정(→RETURNED·잔액 복원): 단독(PURCHASED|RECEIVED) 또는 요청 확정(RETURN_REQUESTED).
export function canAdminFinalizeReturn(status: PurchaseRequestStatus): boolean {
  return (
    status === "PURCHASED" ||
    status === "RECEIVED" ||
    status === "RETURN_REQUESTED"
  );
}
// 관리자 반품 요청 반려(→원 상태 복귀): 요청 대기 건만.
export function canAdminRejectReturn(status: PurchaseRequestStatus): boolean {
  return status === "RETURN_REQUESTED";
}
