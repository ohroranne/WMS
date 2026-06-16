// Story 5.2 AC1 — 카테고리별(개인·회식·공용) 집계 카드 3장 (서버 컴포넌트).
// 공동 예산 카드 톤 답습(brand-navy 제목 + 큰 금액). 건수·합계만 표시(읽기 전용).

import type {
  CategoryAggregate,
  SettlementCategory,
} from "@/lib/domain/settlement";
import { CATEGORY_LABEL, formatKrw } from "@/components/admin/settlement/labels";

const ORDER: SettlementCategory[] = [
  "PERSONAL_SNACK",
  "TEAM_DINNER",
  "COMMON_WELFARE",
];

export function CategorySummaryCards({
  aggregate,
}: {
  aggregate: Record<SettlementCategory, CategoryAggregate>;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {ORDER.map((category) => {
        const { count, totalKrw } = aggregate[category];
        return (
          <div
            key={category}
            className="rounded-lg border border-gray-200 bg-white p-4"
          >
            <p className="text-sm font-medium text-gray-500">
              {CATEGORY_LABEL[category]}
            </p>
            <p className="mt-2 text-2xl font-bold text-brand-navy">
              {formatKrw(totalKrw)}
            </p>
            <p className="mt-1 text-xs text-gray-500">{count}건</p>
          </div>
        );
      })}
    </div>
  );
}
