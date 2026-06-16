// 사용 내역 수정·삭제 요청 도메인 순수 함수 (Story 5.1).
// DB·파일 IO 없음 — 입력→출력만 검증한다. (architecture/coding-standards.md "계산은 도메인 함수로")
// 잔액·예산 재계산 자체는 서비스(edit-request-service.ts)가 담당하고, 여기서는
// "무엇을 바꿀 수 있는가 / 누가 요청·승인할 수 있는가"의 판정 규칙만 둔다.

import { parsePaidAtKst, toYearMonthKst } from "@/lib/domain/expense";

// Prisma enum 에 의존하지 않도록 도메인 자체 문자열 union 으로 정의(인프라 비의존 — 개인/공동 도메인 패턴 답습).
export type RequestTypeValue = "EDIT" | "DELETE";
export type ReviewStatusValue = "PENDING" | "APPROVED" | "REJECTED";
export type ExpenseCategoryValue = "PERSONAL_SNACK" | "TEAM_DINNER" | "COMMON_WELFARE";
export type ExpenseStatusValue = "ACTIVE" | "REFUNDED" | "VOID";

// 결제 금액 상한 — 등록 액션과 동일(10,000,000원).
export const MAX_EXPENSE_AMOUNT = 10_000_000;

// 수정 가능 필드 화이트리스트(D2). 카테고리 변경·첨부 사진 교체·참석자 명단 변경은 범위 외.
export const EDITABLE_FIELDS = [
  "amount",
  "paidAt",
  "merchant",
  "items",
  "memo",
  "dinnerRound",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

// 화면 표기용 필드 라벨(관리자 diff·직원 폼 공용).
export const EDITABLE_FIELD_LABEL: Record<EditableField, string> = {
  amount: "금액",
  paidAt: "결제일",
  merchant: "매장·품목",
  items: "품목",
  memo: "메모",
  dinnerRound: "회식 회차",
};

// 카테고리별로 화면에 보여줄(=수정 가능한) 필드 목록과 순서.
//  - 공통: 금액·결제일·매장·메모
//  - 회식비(TEAM_DINNER): + 회식 회차
//  - 공용 복지비(COMMON_WELFARE): + 품목
// 직원 수정 폼·관리자 직접 수정 폼이 이 단일 규칙을 공유한다(중복 분기 제거 — 카테고리에 안 맞는
// 칸을 숨겨 혼동을 줄인다). 정합성(예: 회식 회차는 회식비만)은 서버 validateProposedChanges 가 최종 검증.
export function editableFieldsForCategory(
  category: ExpenseCategoryValue,
): EditableField[] {
  const fields: EditableField[] = ["amount", "paidAt", "merchant"];
  if (category === "COMMON_WELFARE") fields.push("items");
  if (category === "TEAM_DINNER") fields.push("dinnerRound");
  fields.push("memo");
  return fields;
}

// EDIT 요청의 변경 제안. 보낸 필드만 채워지며(부분 수정), DELETE 요청은 null.
export type ProposedChanges = {
  amount?: number;
  paidAt?: string; // "YYYY-MM-DD" (KST)
  merchant?: string;
  items?: string;
  memo?: string;
  dinnerRound?: string;
};

// 검증·판정에 필요한 원 Expense 의 현재 스냅샷(도메인이 Prisma 행에 직접 의존하지 않게).
export type ExpenseSnapshot = {
  category: ExpenseCategoryValue;
  amount: number;
  merchant: string;
  items: string | null;
  memo: string | null;
  dinnerRound: string | null;
  paidAtYmd: string; // 현재 결제일 "YYYY-MM-DD" (KST)
  yearMonth: string; // 원 결제 yearMonth "2026-06" (교차월 차단 기준)
  status: ExpenseStatusValue;
  payerId: string;
};

// 빈 문자열은 "값 없음(null)"과 동일하게 취급하기 위한 정규화.
function normalize(v: string | null | undefined): string {
  return (v ?? "").trim();
}

// EDIT 요청의 변경 제안을 검증한다.
//  - 금액: 정수·양수·상한(10,000,000)
//  - 결제일: 형식·실존 + **원 결제와 같은 yearMonth**(D3 교차월 차단)
//  - 회식 회차: 회식비(TEAM_DINNER) 내역에만 허용
//  - 문자열 길이 상한(등록 액션과 동일 기준)
//  - **최소 1개 필드가 실제로 바뀌어야 함**(빈 수정 거부)
// 반환 changedFields: 실제로 값이 달라지는 필드 목록(서비스/액션의 금액 변경 판정에 활용).
export function validateProposedChanges(
  expense: Pick<
    ExpenseSnapshot,
    "category" | "amount" | "merchant" | "items" | "memo" | "dinnerRound" | "paidAtYmd" | "yearMonth"
  >,
  proposed: ProposedChanges,
): { ok: boolean; errors: string[]; changedFields: EditableField[] } {
  const errors: string[] = [];
  const changed: EditableField[] = [];

  // amount
  if (proposed.amount !== undefined) {
    if (!Number.isInteger(proposed.amount)) {
      errors.push("금액은 정수(원)만 입력하세요.");
    } else if (proposed.amount <= 0) {
      errors.push("금액은 0보다 커야 합니다.");
    } else if (proposed.amount > MAX_EXPENSE_AMOUNT) {
      errors.push("금액이 너무 큽니다(10,000,000원 이하).");
    } else if (proposed.amount !== expense.amount) {
      changed.push("amount");
    }
  }

  // paidAt — 형식·실존 + 교차월 차단(같은 yearMonth 만 허용, D3)
  if (proposed.paidAt !== undefined) {
    const d = parsePaidAtKst(proposed.paidAt);
    if (!d) {
      errors.push("결제 일자가 올바르지 않습니다.");
    } else if (toYearMonthKst(d) !== expense.yearMonth) {
      errors.push(
        "결제 일자는 같은 달 안에서만 수정할 수 있습니다. 다른 달로 옮기려면 삭제 후 재등록해 주세요.",
      );
    } else if (proposed.paidAt !== expense.paidAtYmd) {
      changed.push("paidAt");
    }
  }

  // merchant — 필수·길이
  if (proposed.merchant !== undefined) {
    const v = normalize(proposed.merchant);
    if (v.length < 1) {
      errors.push("매장·품목을 입력하세요.");
    } else if (v.length > 100) {
      errors.push("매장명은 100자 이내로 입력하세요.");
    } else if (v !== normalize(expense.merchant)) {
      changed.push("merchant");
    }
  }

  // items — 선택(빈 값이면 비우기), 길이
  if (proposed.items !== undefined) {
    const v = normalize(proposed.items);
    if (v.length > 200) {
      errors.push("품목은 200자 이내로 입력하세요.");
    } else if (v !== normalize(expense.items)) {
      changed.push("items");
    }
  }

  // memo — 선택, 길이
  if (proposed.memo !== undefined) {
    const v = normalize(proposed.memo);
    if (v.length > 500) {
      errors.push("메모는 500자 이내로 입력하세요.");
    } else if (v !== normalize(expense.memo)) {
      changed.push("memo");
    }
  }

  // dinnerRound — 회식비에만 허용, 필수·길이
  if (proposed.dinnerRound !== undefined) {
    if (expense.category !== "TEAM_DINNER") {
      errors.push("회식 회차는 회식비 내역에만 수정할 수 있습니다.");
    } else {
      const v = normalize(proposed.dinnerRound);
      if (v.length < 1) {
        errors.push("회식 회차를 입력하세요.");
      } else if (v.length > 100) {
        errors.push("회식 회차는 100자 이내로 입력하세요.");
      } else if (v !== normalize(expense.dinnerRound)) {
        changed.push("dinnerRound");
      }
    }
  }

  // 빈 수정 거부 — 값 오류가 없는데 실제 변경이 0개면 거부.
  if (errors.length === 0 && changed.length === 0) {
    errors.push("변경된 내용이 없습니다. 최소 한 가지 항목을 수정해 주세요.");
  }

  return { ok: errors.length === 0, errors, changedFields: changed };
}

// 직원이 이 내역에 대해 수정·삭제를 요청할 수 있는가.
//  - 본인(payerId === userId) 만 가능(AC2 본인 격리)
//  - ACTIVE 내역만(이미 환불/취소(VOID)된 건 요청 불가)
// 마감월 차단은 요청 액션 진입부의 assertMonthOpen 이 담당한다(Story 5.3, 도메인 순수성 유지).
export function canEmployeeRequest(
  expense: Pick<ExpenseSnapshot, "payerId" | "status">,
  userId: string,
): { ok: boolean; reason?: string } {
  if (expense.payerId !== userId) {
    return {
      ok: false,
      reason: "본인이 등록한 내역만 수정·삭제를 요청할 수 있습니다.",
    };
  }
  if (expense.status !== "ACTIVE") {
    return {
      ok: false,
      reason: "이미 환불·취소된 내역은 수정·삭제를 요청할 수 없습니다.",
    };
  }
  return { ok: true };
}

// 관리자가 이 요청을 승인·반려할 수 있는가 — PENDING 만 처리 가능(이미 처리된 요청 재처리 차단).
export function canAdminReview(request: {
  status: ReviewStatusValue;
}): { ok: boolean; reason?: string } {
  if (request.status !== "PENDING") {
    return { ok: false, reason: "이미 처리된 요청입니다." };
  }
  return { ok: true };
}

// 화면 표기 — 요청 유형 라벨.
export function requestTypeLabel(type: RequestTypeValue): string {
  return type === "EDIT" ? "수정" : "삭제";
}

// 화면 표기 — 검토 상태 라벨.
export function reviewStatusLabel(status: ReviewStatusValue): string {
  switch (status) {
    case "PENDING":
      return "검토 대기";
    case "APPROVED":
      return "승인됨";
    case "REJECTED":
      return "반려됨";
  }
}
