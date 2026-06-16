// Story 5.2 AC1 — 직원별 개인 간식비 사용액 표 (서버 컴포넌트).
// 기본 정렬: 사용액 내림차순(AC4). 사용 0원 직원도 포함(누락 인지용).

import type { EmployeePersonalUsage } from "@/lib/domain/settlement";
import { formatKrw } from "@/components/admin/settlement/labels";

export function EmployeeBreakdownTable({
  rows,
}: {
  rows: EmployeePersonalUsage[];
}) {
  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
        표시할 직원이 없습니다.
      </p>
    );
  }

  // 사용액 내림차순, 동액이면 이름 오름차순(안정적 표시).
  const sorted = [...rows].sort(
    (a, b) => b.usedKrw - a.usedKrw || a.name.localeCompare(b.name, "ko"),
  );

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-gray-50 text-left text-xs text-gray-500">
            <th className="px-4 py-2 font-medium">직원</th>
            <th className="px-4 py-2 text-right font-medium">사용액</th>
            <th className="px-4 py-2 text-right font-medium">건수</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {sorted.map((row) => (
            <tr key={row.userId}>
              <td className="px-4 py-2 text-brand-navy">{row.name}</td>
              <td className="px-4 py-2 text-right font-medium text-brand-navy">
                {formatKrw(row.usedKrw)}
              </td>
              <td className="px-4 py-2 text-right text-gray-500">
                {row.count}건
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
