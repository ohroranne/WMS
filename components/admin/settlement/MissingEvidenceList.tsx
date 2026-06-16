// Story 5.2 AC2/AC5 — 증빙 누락 + 온라인 구매 수령 미확인 목록 (서버 컴포넌트).
// 기본 정렬: 누락(Expense)은 일자(paidAt) 내림차순, 수령 미확인은 결제월 내림차순(AC4).
// 각 건은 "해당 내역으로 이동"(AC5): Expense=카테고리 내역 화면 + 관리자 직접 수정·삭제(5.1),
// 수령 미확인=구매 취합 화면(D2 — 수령 처리는 그 화면이 소유).

import Link from "next/link";
import type {
  MissingEvidence,
  UnreceivedPurchase,
} from "@/lib/domain/settlement";
import {
  CATEGORY_LABEL,
  CATEGORY_LIST_HREF,
  adminEditHref,
  formatKrw,
  formatKstYmd,
} from "@/components/admin/settlement/labels";

export function MissingEvidenceList({
  items,
  purchases,
}: {
  items: MissingEvidence[];
  purchases: UnreceivedPurchase[];
}) {
  if (items.length === 0 && purchases.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
        이번 달 누락 건이 없습니다.
      </p>
    );
  }

  const sortedItems = [...items].sort(
    (a, b) => b.paidAt.getTime() - a.paidAt.getTime(),
  );
  const sortedPurchases = [...purchases].sort((a, b) =>
    b.paidYearMonth.localeCompare(a.paidYearMonth),
  );

  return (
    <div className="flex flex-col gap-4">
      {sortedItems.length > 0 && (
        <ul className="flex flex-col gap-2">
          {sortedItems.map((m) => (
            <li
              key={`${m.expenseId}-${m.reason}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-white px-2 py-0.5 text-xs text-gray-600">
                  {CATEGORY_LABEL[m.category]}
                </span>
                <span className="font-medium text-brand-navy">
                  {m.payerName}
                </span>
                <span className="text-gray-500">{formatKstYmd(m.paidAt)}</span>
                <span className="text-gray-700">{formatKrw(m.amount)}</span>
                <span className="text-gray-700">{m.merchant}</span>
                <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-xs font-medium text-amber-900">
                  {m.reason}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <Link
                  href={CATEGORY_LIST_HREF[m.category]}
                  className="text-brand-blue hover:underline"
                >
                  내역 보기
                </Link>
                <Link
                  href={adminEditHref(m.expenseId)}
                  className="text-brand-blue hover:underline"
                >
                  수정·삭제
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      {sortedPurchases.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold text-gray-500">
            온라인 구매 — 수령 미확인
          </p>
          <ul className="flex flex-col gap-2">
            {sortedPurchases.map((p) => (
              <li
                key={p.purchaseRequestId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-brand-navy">
                    {p.requesterName}
                  </span>
                  <span className="text-gray-700">
                    {p.itemName ?? "(품목명 없음)"}
                  </span>
                  <span className="text-gray-500">{p.paidYearMonth}</span>
                  <span className="text-gray-700">
                    {formatKrw(p.estimatedAmount)}
                  </span>
                  <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-xs font-medium text-amber-900">
                    {p.reason}
                  </span>
                </div>
                <Link
                  href="/admin/purchase-batches"
                  className="text-xs text-brand-blue hover:underline"
                >
                  구매 취합 화면
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
