// 월말 정산 대시보드 도메인 순수 함수 (Story 5.2).
// DB·파일 IO 없음 — 입력→출력만 검증한다. (architecture/coding-standards.md "계산은 도메인 함수로")
// 이 스토리는 읽기 전용 조회·집계 화면이다. 여기서는 "어떻게 집계·판정하는가"의
// 규칙만 두고, DB 조회·매핑은 서비스(settlement-service.ts)가 담당한다.
//
// 정합성 핵심:
//  - 모든 집계·누락·중복 판정은 status==="ACTIVE" 만 대상으로 한다.
//    (5.1 삭제 승인=VOID 소프트 삭제, REFUNDED 는 환불 처리 → 정산 수치에서 제외)
//  - 금액은 정수 KRW. Float·소수점 금지. 합산만 하며 잔액 컬럼을 만들지 않는다.

import { toYmdKst } from "@/lib/domain/expense";

// Prisma enum 에 의존하지 않도록 도메인 자체 문자열 union 으로 정의(인프라 비의존 — 개인/공동 도메인 패턴 답습).
export type SettlementCategory =
  | "PERSONAL_SNACK"
  | "TEAM_DINNER"
  | "COMMON_WELFARE";
export type SettlementExpenseStatus = "ACTIVE" | "REFUNDED" | "VOID";

// 집계·판정에 필요한 최소 필드만 담은 "화면·집계용 평면 타입"(DB 모델 아님).
// 서비스가 Expense + Attachment(count) + ExpenseAttendee(count) + payer.name 을 매핑해 넘긴다.
// 주의: Expense 누락 판정에는 "물품 사진(PRODUCT)" 필수 규칙이 없다 — 물품 증빙은
//       온라인 구매 전용(4.3 수령 시 필수)이며 5.2 에서는 findUnreceivedPurchases 가 그 공백을 잡는다.
//       따라서 productCount 를 두지 않는다(두면 미사용 필드로 혼동 유발).
export type SettlementExpense = {
  id: string;
  payerId: string;
  payerName: string;
  category: SettlementCategory;
  amount: number; // 정수 KRW
  paidAt: Date;
  merchant: string;
  yearMonth: string; // "2026-05"
  status: SettlementExpenseStatus;
  receiptCount: number; // 영수증(RECEIPT) 첨부 수
  attendeeCount: number; // 회식 참석자 수
  dinnerRound?: string | null;
};

// 온라인 구매 "수령 미확인" 판정용 평면 타입(D3). 서비스가 PurchaseRequest 를 매핑해 넘긴다.
export type SettlementPurchase = {
  id: string;
  requesterName: string;
  itemName: string | null; // 품목명(기존 신청은 없을 수 있어 null)
  itemUrl: string;
  quantity: number;
  estimatedAmount: number; // 정수 KRW
  status:
    | "REQUESTED"
    | "BATCHED"
    | "PURCHASED"
    | "RECEIVED"
    | "RETURN_REQUESTED"
    | "CANCELLED"
    | "RETURNED";
  paidYearMonth: string; // 결제(배치 마감)월 "2026-05"
};

// ─── AC1: 카테고리별 집계 ────────────────────────────────────────────
// 카테고리별(개인·회식·공용) { count, totalKrw }. ACTIVE 만 합산(VOID·REFUNDED 제외).
export type CategoryAggregate = { count: number; totalKrw: number };

export function aggregateByCategory(
  expenses: readonly SettlementExpense[],
): Record<SettlementCategory, CategoryAggregate> {
  const result: Record<SettlementCategory, CategoryAggregate> = {
    PERSONAL_SNACK: { count: 0, totalKrw: 0 },
    TEAM_DINNER: { count: 0, totalKrw: 0 },
    COMMON_WELFARE: { count: 0, totalKrw: 0 },
  };
  for (const e of expenses) {
    if (e.status !== "ACTIVE") continue;
    const agg = result[e.category];
    agg.count += 1;
    agg.totalKrw += e.amount;
  }
  return result;
}

// ─── AC1: 직원별 개인 간식비 집계 ─────────────────────────────────────
// 사용 내역이 없는 ACTIVE 직원도 0 원으로 표에 포함(누락 인지용).
export type EmployeePersonalUsage = {
  userId: string;
  name: string;
  usedKrw: number;
  count: number;
};

export function aggregatePersonalByEmployee(
  expenses: readonly SettlementExpense[],
  users: readonly { id: string; name: string }[],
): EmployeePersonalUsage[] {
  // 직원 전원을 0 으로 초기화 → ACTIVE 개인 간식비만 가산.
  const byUser = new Map<string, EmployeePersonalUsage>();
  for (const u of users) {
    byUser.set(u.id, { userId: u.id, name: u.name, usedKrw: 0, count: 0 });
  }
  for (const e of expenses) {
    if (e.status !== "ACTIVE") continue;
    if (e.category !== "PERSONAL_SNACK") continue;
    const row = byUser.get(e.payerId);
    if (!row) continue; // 명단에 없는 결제자(퇴사 등)는 직원 표에서 제외 — 누락은 별도 섹션이 잡음.
    row.usedKrw += e.amount;
    row.count += 1;
  }
  return [...byUser.values()];
}

// ─── AC2: 증빙 누락 판정 ─────────────────────────────────────────────
// 카테고리별 필수 증빙(D3):
//   개인 간식비·공용 복지비 = 영수증(RECEIPT) 1장 이상 → 0 이면 "영수증 누락"
//   회식비 = 영수증 + 참석자 명단 → 각각 0 이면 "영수증 누락" / "참석자 명단 누락"(둘 다면 2건)
// status==="ACTIVE" 만 검사.
export type MissingEvidence = {
  expenseId: string;
  category: SettlementCategory;
  payerName: string;
  amount: number;
  paidAt: Date;
  merchant: string; // 어디서 썼는지(내역보기 없이 식별)
  reason: string;
};

export function findMissingEvidence(
  expenses: readonly SettlementExpense[],
): MissingEvidence[] {
  const missing: MissingEvidence[] = [];
  for (const e of expenses) {
    if (e.status !== "ACTIVE") continue;
    const base = {
      expenseId: e.id,
      category: e.category,
      payerName: e.payerName,
      amount: e.amount,
      paidAt: e.paidAt,
      merchant: e.merchant,
    };
    if (e.receiptCount === 0) {
      missing.push({ ...base, reason: "영수증 누락" });
    }
    if (e.category === "TEAM_DINNER" && e.attendeeCount === 0) {
      missing.push({ ...base, reason: "참석자 명단 누락" });
    }
  }
  return missing;
}

// ─── AC2: 온라인 구매 "수령 미확인" 판정(D3) ──────────────────────────
// 결제완료(PURCHASED) 인데 수령확인(RECEIVED)·반품(RETURNED)·취소(CANCELLED) 가 아닌 건 =
// 물품 증빙 공백(4.3 에서 수령 시 물품 사진 필수). 상태 판정만 — DB 조회는 서비스.
export type UnreceivedPurchase = {
  purchaseRequestId: string;
  requesterName: string;
  itemName: string | null; // 무슨 물품인지(내역보기 없이 식별). 기존 신청은 null.
  estimatedAmount: number;
  paidYearMonth: string;
  reason: string;
};

export function findUnreceivedPurchases(
  purchases: readonly SettlementPurchase[],
): UnreceivedPurchase[] {
  const result: UnreceivedPurchase[] = [];
  for (const p of purchases) {
    if (p.status !== "PURCHASED") continue;
    result.push({
      purchaseRequestId: p.id,
      requesterName: p.requesterName,
      itemName: p.itemName,
      estimatedAmount: p.estimatedAmount,
      paidYearMonth: p.paidYearMonth,
      reason: "수령 미확인",
    });
  }
  return result;
}

// ─── AC3: 중복 의심 그룹 ─────────────────────────────────────────────
// 같은 payerId + amount + paidAt(KST 일자 단위, 시각 무시) + merchant(공백 트림·소문자 정규화)
// 가 2건 이상이면 한 그룹. status==="ACTIVE" 만. 표시·경고만 하며 자동 차단/삭제하지 않음(D4).
export type DuplicateGroupItem = {
  expenseId: string;
  category: SettlementCategory;
  paidAt: Date;
  merchant: string; // 원본 매장명(정규화 전 — 표시용)
};
export type DuplicateGroup = {
  key: string;
  payerId: string;
  payerName: string;
  amount: number; // 그룹 공통 금액
  count: number;
  items: DuplicateGroupItem[];
};

// 중복 판정 키 — 정규화는 순수 함수로 분리(테스트 가능).
export function duplicateKey(e: {
  payerId: string;
  amount: number;
  paidAt: Date;
  merchant: string;
}): string {
  const ymd = toYmdKst(e.paidAt); // KST 일자(시각 무시)
  const merchant = e.merchant.trim().toLowerCase();
  return `${e.payerId}|${e.amount}|${ymd}|${merchant}`;
}

export function findDuplicateSuspects(
  expenses: readonly SettlementExpense[],
): DuplicateGroup[] {
  const byKey = new Map<string, SettlementExpense[]>();
  for (const e of expenses) {
    if (e.status !== "ACTIVE") continue;
    const key = duplicateKey(e);
    const arr = byKey.get(key) ?? [];
    arr.push(e);
    byKey.set(key, arr);
  }

  const groups: DuplicateGroup[] = [];
  for (const [key, arr] of byKey) {
    if (arr.length < 2) continue;
    const first = arr[0];
    groups.push({
      key,
      payerId: first.payerId,
      payerName: first.payerName,
      amount: first.amount,
      count: arr.length,
      items: arr.map((e) => ({
        expenseId: e.id,
        category: e.category,
        paidAt: e.paidAt,
        merchant: e.merchant,
      })),
    });
  }
  return groups;
}

// ─── AC4 필터 주의 ───────────────────────────────────────────────────
// 직원·카테고리·기간 필터는 도메인 메모리 함수가 아니라 조회 서비스의 Prisma where 에서
// 적용한다(settlement-service.getSettlementData). 서버 컴포넌트에서 전체를 불러와 메모리로
// 거르는 것보다 DB 단계에서 좁히는 편이 효율·정합에 맞기 때문 — 별도 applyFilters 는 두지 않는다.
