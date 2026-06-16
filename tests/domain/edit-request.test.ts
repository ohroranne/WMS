import { describe, it, expect } from "vitest";
import {
  validateProposedChanges,
  canEmployeeRequest,
  canAdminReview,
  requestTypeLabel,
  reviewStatusLabel,
  editableFieldsForCategory,
  EDITABLE_FIELDS,
  MAX_EXPENSE_AMOUNT,
  type ExpenseSnapshot,
} from "@/lib/domain/edit-request";

// Story 5.1 — 수정·삭제 요청 도메인 순수 함수 고정. DB·IO 없음 — Vitest 단독 실행.

// 기준 스냅샷: 회식비(TEAM_DINNER) 2026-06 결제 1건.
function snapshot(over: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot {
  return {
    category: "TEAM_DINNER",
    amount: 30000,
    merchant: "고깃집",
    items: null,
    memo: null,
    dinnerRound: "6월 제1회",
    paidAtYmd: "2026-06-10",
    yearMonth: "2026-06",
    status: "ACTIVE",
    payerId: "user-1",
    ...over,
  };
}

describe("validateProposedChanges — 금액 검증", () => {
  it("정상 금액 변경 → ok, changedFields=[amount]", () => {
    const r = validateProposedChanges(snapshot(), { amount: 25000 });
    expect(r.ok).toBe(true);
    expect(r.changedFields).toEqual(["amount"]);
  });

  it("동일 금액 → 변경 없음으로 거부(빈 수정)", () => {
    const r = validateProposedChanges(snapshot({ amount: 30000 }), { amount: 30000 });
    expect(r.ok).toBe(false);
    expect(r.changedFields).toEqual([]);
  });

  it("0 이하 거부", () => {
    expect(validateProposedChanges(snapshot(), { amount: 0 }).ok).toBe(false);
    expect(validateProposedChanges(snapshot(), { amount: -1 }).ok).toBe(false);
  });

  it("정수 아님 거부", () => {
    expect(validateProposedChanges(snapshot(), { amount: 100.5 }).ok).toBe(false);
  });

  it("상한 초과 거부", () => {
    expect(
      validateProposedChanges(snapshot(), { amount: MAX_EXPENSE_AMOUNT + 1 }).ok,
    ).toBe(false);
    expect(
      validateProposedChanges(snapshot(), { amount: MAX_EXPENSE_AMOUNT }).ok,
    ).toBe(true);
  });
});

describe("validateProposedChanges — 결제일 교차월 차단(D3)", () => {
  it("같은 달 안의 다른 날 → 허용", () => {
    const r = validateProposedChanges(snapshot(), { paidAt: "2026-06-20" });
    expect(r.ok).toBe(true);
    expect(r.changedFields).toEqual(["paidAt"]);
  });

  it("다른 달(차월) → 거부", () => {
    const r = validateProposedChanges(snapshot(), { paidAt: "2026-07-01" });
    expect(r.ok).toBe(false);
  });

  it("이전 달 → 거부", () => {
    const r = validateProposedChanges(snapshot(), { paidAt: "2026-05-31" });
    expect(r.ok).toBe(false);
  });

  it("형식 오류 → 거부", () => {
    expect(validateProposedChanges(snapshot(), { paidAt: "2026/06/10" }).ok).toBe(false);
    expect(validateProposedChanges(snapshot(), { paidAt: "2026-02-30" }).ok).toBe(false);
  });

  it("같은 날짜 그대로 → 변경 없음으로 거부", () => {
    const r = validateProposedChanges(snapshot(), { paidAt: "2026-06-10" });
    expect(r.ok).toBe(false);
  });
});

describe("validateProposedChanges — 회식 회차 오용 차단", () => {
  it("회식비가 아닌데 dinnerRound 보내면 거부", () => {
    const r = validateProposedChanges(
      snapshot({ category: "PERSONAL_SNACK", dinnerRound: null }),
      { dinnerRound: "1회" },
    );
    expect(r.ok).toBe(false);
  });

  it("회식비에서 회차 변경 → 허용", () => {
    const r = validateProposedChanges(snapshot(), { dinnerRound: "6월 제2회" });
    expect(r.ok).toBe(true);
    expect(r.changedFields).toEqual(["dinnerRound"]);
  });
});

describe("validateProposedChanges — 문자열 필드·복합", () => {
  it("매장 빈 값 거부", () => {
    expect(validateProposedChanges(snapshot(), { merchant: "   " }).ok).toBe(false);
  });

  it("메모만 변경(빈→값) 허용", () => {
    const r = validateProposedChanges(snapshot({ memo: null }), { memo: "정정" });
    expect(r.ok).toBe(true);
    expect(r.changedFields).toEqual(["memo"]);
  });

  it("여러 필드 동시 변경 → changedFields 다건", () => {
    const r = validateProposedChanges(snapshot(), {
      amount: 25000,
      merchant: "백숙집",
    });
    expect(r.ok).toBe(true);
    expect(r.changedFields.sort()).toEqual(["amount", "merchant"]);
  });

  it("아무 필드도 안 보내면 거부", () => {
    expect(validateProposedChanges(snapshot(), {}).ok).toBe(false);
  });
});

describe("canEmployeeRequest — 본인·ACTIVE 가드", () => {
  it("본인 + ACTIVE → ok", () => {
    expect(canEmployeeRequest(snapshot(), "user-1").ok).toBe(true);
  });

  it("타인 → 거부", () => {
    const r = canEmployeeRequest(snapshot(), "user-2");
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
  });

  it("REFUNDED/VOID → 거부", () => {
    expect(canEmployeeRequest(snapshot({ status: "REFUNDED" }), "user-1").ok).toBe(false);
    expect(canEmployeeRequest(snapshot({ status: "VOID" }), "user-1").ok).toBe(false);
  });
});

describe("canAdminReview — PENDING 만 처리 가능", () => {
  it("PENDING → ok", () => {
    expect(canAdminReview({ status: "PENDING" }).ok).toBe(true);
  });

  it("APPROVED/REJECTED → 거부(이미 처리된 요청 재처리 차단)", () => {
    expect(canAdminReview({ status: "APPROVED" }).ok).toBe(false);
    expect(canAdminReview({ status: "REJECTED" }).ok).toBe(false);
  });
});

describe("라벨·상수", () => {
  it("requestTypeLabel", () => {
    expect(requestTypeLabel("EDIT")).toBe("수정");
    expect(requestTypeLabel("DELETE")).toBe("삭제");
  });

  it("reviewStatusLabel", () => {
    expect(reviewStatusLabel("PENDING")).toBe("검토 대기");
    expect(reviewStatusLabel("APPROVED")).toBe("승인됨");
    expect(reviewStatusLabel("REJECTED")).toBe("반려됨");
  });

  it("EDITABLE_FIELDS 화이트리스트(카테고리·첨부·참석자 제외)", () => {
    expect([...EDITABLE_FIELDS]).toEqual([
      "amount",
      "paidAt",
      "merchant",
      "items",
      "memo",
      "dinnerRound",
    ]);
  });
});

describe("editableFieldsForCategory — 카테고리별 표시 필드", () => {
  it("개인 간식비: 금액·결제일·매장·메모(회차·품목 없음)", () => {
    expect(editableFieldsForCategory("PERSONAL_SNACK")).toEqual([
      "amount",
      "paidAt",
      "merchant",
      "memo",
    ]);
  });

  it("회식비: 매장 뒤에 회식 회차가 들어가고 품목은 없다", () => {
    expect(editableFieldsForCategory("TEAM_DINNER")).toEqual([
      "amount",
      "paidAt",
      "merchant",
      "dinnerRound",
      "memo",
    ]);
  });

  it("공용 복지비: 매장 뒤에 품목이 들어가고 회차는 없다", () => {
    expect(editableFieldsForCategory("COMMON_WELFARE")).toEqual([
      "amount",
      "paidAt",
      "merchant",
      "items",
      "memo",
    ]);
  });

  it("어떤 카테고리든 메모는 항상 마지막, 모든 필드는 화이트리스트 안", () => {
    for (const c of ["PERSONAL_SNACK", "TEAM_DINNER", "COMMON_WELFARE"] as const) {
      const fields = editableFieldsForCategory(c);
      expect(fields[fields.length - 1]).toBe("memo");
      expect(fields.every((f) => EDITABLE_FIELDS.includes(f))).toBe(true);
    }
  });
});
