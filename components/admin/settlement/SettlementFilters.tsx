// Story 5.2 AC4 — 정산 필터 바 (서버 컴포넌트 + GET form).
// 기간(월 선택)·직원·카테고리를 URL searchParams 로 갱신한다(method="get" → 새로고침·공유 가능,
// 클라이언트 JS 불필요). 빈 값은 제출 시 빈 문자열로 들어가며 페이지가 기본값으로 폴백한다.

import type { SettlementCategory } from "@/lib/domain/settlement";
import { CATEGORY_LABEL } from "@/components/admin/settlement/labels";

const CATEGORY_OPTIONS: SettlementCategory[] = [
  "PERSONAL_SNACK",
  "TEAM_DINNER",
  "COMMON_WELFARE",
];

export function SettlementFilters({
  yearMonth,
  employeeId,
  category,
  employees,
}: {
  yearMonth: string;
  employeeId?: string;
  category?: SettlementCategory;
  employees: { id: string; name: string }[];
}) {
  return (
    <form
      method="get"
      className="flex flex-wrap items-end gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3"
    >
      <label className="flex flex-col gap-1 text-xs text-gray-600">
        기간(월)
        <input
          type="month"
          name="ym"
          defaultValue={yearMonth}
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-brand-navy"
        />
      </label>

      <label className="flex flex-col gap-1 text-xs text-gray-600">
        직원
        <select
          name="employee"
          defaultValue={employeeId ?? ""}
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-brand-navy"
        >
          <option value="">전체</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs text-gray-600">
        카테고리
        <select
          name="category"
          defaultValue={category ?? ""}
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-brand-navy"
        >
          <option value="">전체</option>
          {CATEGORY_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>

      <button
        type="submit"
        className="rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
      >
        조회
      </button>
    </form>
  );
}
