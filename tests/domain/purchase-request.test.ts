import { describe, it, expect } from "vitest";
import {
  PURCHASE_MAX_AMOUNT_KRW,
  PURCHASE_MAX_QUANTITY,
  PURCHASE_STATUS_LABEL,
  isCancellablePurchase,
  isReceivablePurchase,
  canEmployeeRequestReturn,
  canAdminFinalizeReturn,
  canAdminRejectReturn,
  type PurchaseRequestStatus,
} from "@/lib/domain/purchase-request";

// Story 4.1 — 온라인 구매 신청 도메인 순수 함수·상수 고정.
// Story 4.4 — 반품 흐름 상태 판정 3함수 + RETURN_REQUESTED 라벨 추가.
// DB·IO 없음 — Vitest 단독 실행.

const ALL_STATUSES: PurchaseRequestStatus[] = [
  "REQUESTED",
  "BATCHED",
  "PURCHASED",
  "RECEIVED",
  "RETURN_REQUESTED",
  "CANCELLED",
  "RETURNED",
];

describe("isCancellablePurchase — 결제 전(REQUESTED)만 취소 가능 (AC10)", () => {
  it("REQUESTED → true", () => {
    expect(isCancellablePurchase("REQUESTED")).toBe(true);
  });

  it("REQUESTED 외 6개 상태 → 모두 false", () => {
    for (const status of ALL_STATUSES) {
      if (status === "REQUESTED") continue;
      expect(isCancellablePurchase(status)).toBe(false);
    }
  });
});

describe("isReceivablePurchase — 결제완료(PURCHASED)만 수령 확인 가능 (Story 4.3 AC1·5)", () => {
  it("PURCHASED → true", () => {
    expect(isReceivablePurchase("PURCHASED")).toBe(true);
  });

  it("PURCHASED 외 6개 상태 → 모두 false", () => {
    for (const status of ALL_STATUSES) {
      if (status === "PURCHASED") continue;
      expect(isReceivablePurchase(status)).toBe(false);
    }
  });
});

// ─── Story 4.4: 반품 흐름 상태 판정 3함수 (7개 상태 고정) ──────────────
describe("canEmployeeRequestReturn — 결제완료·수령확인만 반품 요청 가능 (Story 4.4 AC4)", () => {
  it("PURCHASED·RECEIVED → true", () => {
    expect(canEmployeeRequestReturn("PURCHASED")).toBe(true);
    expect(canEmployeeRequestReturn("RECEIVED")).toBe(true);
  });

  it("그 외 5개 상태 → 모두 false", () => {
    for (const status of ALL_STATUSES) {
      if (status === "PURCHASED" || status === "RECEIVED") continue;
      expect(canEmployeeRequestReturn(status)).toBe(false);
    }
  });
});

describe("canAdminFinalizeReturn — 결제완료·수령확인·반품요청만 확정 가능 (Story 4.4 AC4)", () => {
  it("PURCHASED·RECEIVED·RETURN_REQUESTED → true", () => {
    expect(canAdminFinalizeReturn("PURCHASED")).toBe(true);
    expect(canAdminFinalizeReturn("RECEIVED")).toBe(true);
    expect(canAdminFinalizeReturn("RETURN_REQUESTED")).toBe(true);
  });

  it("그 외 4개 상태 → 모두 false", () => {
    for (const status of ALL_STATUSES) {
      if (
        status === "PURCHASED" ||
        status === "RECEIVED" ||
        status === "RETURN_REQUESTED"
      )
        continue;
      expect(canAdminFinalizeReturn(status)).toBe(false);
    }
  });
});

describe("canAdminRejectReturn — 반품요청만 반려 가능 (Story 4.4 AC4)", () => {
  it("RETURN_REQUESTED → true", () => {
    expect(canAdminRejectReturn("RETURN_REQUESTED")).toBe(true);
  });

  it("그 외 6개 상태 → 모두 false", () => {
    for (const status of ALL_STATUSES) {
      if (status === "RETURN_REQUESTED") continue;
      expect(canAdminRejectReturn(status)).toBe(false);
    }
  });
});

describe("PURCHASE_STATUS_LABEL — 7개 상태 한국어 라벨 매핑", () => {
  it("각 상태가 기대 라벨로 매핑된다", () => {
    expect(PURCHASE_STATUS_LABEL).toEqual({
      REQUESTED: "신청됨",
      BATCHED: "취합됨",
      PURCHASED: "결제완료",
      RECEIVED: "수령확인",
      RETURN_REQUESTED: "반품요청",
      CANCELLED: "취소됨",
      RETURNED: "반품됨",
    });
  });

  it("7개 상태 모두 라벨이 존재한다", () => {
    for (const status of ALL_STATUSES) {
      expect(PURCHASE_STATUS_LABEL[status]).toBeTruthy();
    }
  });
});

describe("입력 한도 상수", () => {
  it("PURCHASE_MAX_AMOUNT_KRW = 10,000,000 (개인 간식비 등록과 동일 상한)", () => {
    expect(PURCHASE_MAX_AMOUNT_KRW).toBe(10_000_000);
  });

  it("PURCHASE_MAX_QUANTITY = 1,000", () => {
    expect(PURCHASE_MAX_QUANTITY).toBe(1_000);
  });
});
