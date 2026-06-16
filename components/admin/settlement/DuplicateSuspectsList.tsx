// Story 5.2 AC3/AC5 — 중복 의심 그룹 목록 (서버 컴포넌트).
// 기본 정렬: 그룹을 금액 내림차순(큰 금액 의심 먼저, AC4). "중복 의심"은 경고 표시일 뿐
// 자동 차단/삭제하지 않는다(관리자 판단, D4). 각 건은 카테고리 내역 화면으로 이동(AC5).

import Link from "next/link";
import type { DuplicateGroup } from "@/lib/domain/settlement";
import {
  CATEGORY_LABEL,
  CATEGORY_LIST_HREF,
  adminEditHref,
  formatKrw,
  formatKstYmd,
} from "@/components/admin/settlement/labels";

export function DuplicateSuspectsList({
  groups,
}: {
  groups: DuplicateGroup[];
}) {
  if (groups.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
        중복 의심 건이 없습니다.
      </p>
    );
  }

  const sorted = [...groups].sort((a, b) => b.amount - a.amount);

  return (
    <ul className="flex flex-col gap-3">
      {sorted.map((g) => (
        <li
          key={g.key}
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-brand-navy">{g.payerName}</span>
            <span className="text-gray-700">{formatKrw(g.amount)}</span>
            <span className="rounded-full bg-red-200/70 px-2 py-0.5 text-xs font-medium text-red-900">
              같은 결제 {g.count}건 의심
            </span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {g.items.map((item) => (
              <li
                key={item.expenseId}
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600"
              >
                <span>
                  {formatKstYmd(item.paidAt)} · {CATEGORY_LABEL[item.category]} ·{" "}
                  {item.merchant}
                </span>
                <span className="flex items-center gap-3">
                  <Link
                    href={CATEGORY_LIST_HREF[item.category]}
                    className="text-brand-blue hover:underline"
                  >
                    내역 보기
                  </Link>
                  <Link
                    href={adminEditHref(item.expenseId)}
                    className="text-brand-blue hover:underline"
                  >
                    수정·삭제
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
