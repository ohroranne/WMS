import type { CommonBudgetCategory } from "@/lib/domain/common-budget";

// Story 3.1 — 공동 예산 카드 1장(회식비 또는 공용 복지비).
// 순수 서버 컴포넌트(props 만 받음, "use client" 금지 — 조회 전용·인터랙션 없음).
// AC4: 회사 단위 강조 — 인당 환산 잔액·"내 몫" 표현 금지. 인당 단가는 산정 공식 설명용으로만.

type Props = {
  category: CommonBudgetCategory;
  yearMonth: string;
  grantAmount: number;
  headcount: number;
  balanceKrw: number;
  perHeadKrw: number;
};

// 금액 표시 — 별도 유틸 분리는 Epic 2 UX 잔손질 백로그(현재는 인라인).
function formatKrw(krw: number): string {
  return krw.toLocaleString("ko-KR") + " 원";
}

export function CommonBudgetSummaryCard({
  category,
  grantAmount,
  headcount,
  balanceKrw,
  perHeadKrw,
}: Props) {
  const label = category === "TEAM_DINNER" ? "회식비" : "공용 복지비";

  return (
    <div className="rounded-md border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h3 className="text-base font-bold text-brand-navy">{label}</h3>
      </div>
      <p className="mt-0.5 text-xs text-gray-500">
        회사 공동 예산입니다 — 개인에게 배분되지 않습니다.
      </p>

      <dl className="mt-4 space-y-3">
        <div className="flex items-baseline justify-between">
          <dt className="text-sm text-gray-600">현재 잔액</dt>
          <dd className="text-2xl font-bold text-brand-navy">
            {formatKrw(balanceKrw)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-sm text-gray-600">이번 달 산정 예산</dt>
          <dd className="text-base font-semibold text-gray-800">
            {formatKrw(grantAmount)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-sm text-gray-600">산정 시 재직 인원</dt>
          <dd className="text-sm text-gray-800">
            {headcount.toLocaleString("ko-KR")}명
          </dd>
        </div>
      </dl>

      <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-600">
        산정 공식: {headcount.toLocaleString("ko-KR")}명 ×{" "}
        {perHeadKrw.toLocaleString("ko-KR")}원 ={" "}
        {grantAmount.toLocaleString("ko-KR")}원
      </p>
    </div>
  );
}
