// 관리자 직원별 구매 신청 현황(읽기 전용, Epic5 UX). 직원을 고르면 그 직원의 구매 신청을
// 상태와 함께 한눈에 보여주고, 각 건은 상태에 맞는 기존 처리 화면으로 데려다준다(새 액션 없음).
//  - 결제 전 취소: 직원 본인(구매 신청 화면) — 관리자 승인 절차 없음
//  - 결제·수령 후 되돌리기: 구매 반품 화면
//  - 취합/결제: 구매 취합 화면

import Link from "next/link";
import {
  PURCHASE_STATUS_LABEL,
  type PurchaseRequestStatus,
} from "@/lib/domain/purchase-request";

const STATUS_BADGE_CLS: Record<PurchaseRequestStatus, string> = {
  REQUESTED: "bg-blue-50 text-blue-700",
  BATCHED: "bg-amber-50 text-amber-700",
  PURCHASED: "bg-indigo-50 text-indigo-700",
  RECEIVED: "bg-green-50 text-green-700",
  RETURN_REQUESTED: "bg-orange-50 text-orange-700",
  CANCELLED: "bg-gray-100 text-gray-500",
  RETURNED: "bg-gray-100 text-gray-500",
};

// 상태별 "어디서 처리하는지" 안내·링크(새 기능 없이 기존 화면으로 연결).
// 반품 관련은 ?requestId= 로 그 신청을 구매 반품 화면에서 자동 선택/강조한다(딥링크).
function actionFor(
  status: PurchaseRequestStatus,
  id: string,
): { href?: string; label: string } {
  switch (status) {
    case "REQUESTED":
      return { href: "/admin/purchase-batches", label: "구매 취합에서 결제 (취소는 직원 본인)" };
    case "BATCHED":
      return { href: "/admin/purchase-batches", label: "구매 취합에서 처리" };
    case "PURCHASED":
    case "RECEIVED":
      return {
        href: `/admin/purchase-returns?requestId=${encodeURIComponent(id)}#admin-return-form`,
        label: "반품 처리",
      };
    case "RETURN_REQUESTED":
      return {
        href: `/admin/purchase-returns?requestId=${encodeURIComponent(id)}#target-return`,
        label: "반품 요청 확정",
      };
    case "CANCELLED":
    case "RETURNED":
      return { label: "처리 완료" };
  }
}

function krw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

function formatKstDate(d: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export type AdminPurchaseRow = {
  id: string;
  itemName: string | null;
  itemUrl: string;
  quantity: number;
  estimatedAmount: number;
  status: PurchaseRequestStatus;
  createdAt: Date;
};

export function EmployeePurchaseRequestsView({
  employees,
  selectedEmployeeId,
  requests,
}: {
  employees: { id: string; name: string }[];
  selectedEmployeeId?: string;
  requests: AdminPurchaseRow[];
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      {/* 직원 선택(GET 폼 — 새로고침·공유 가능) */}
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-gray-700">직원 선택</span>
          <select
            name="employee"
            defaultValue={selectedEmployeeId ?? ""}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
          >
            <option value="">직원을 선택하세요</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue"
        >
          구매 신청 보기
        </button>
      </form>

      {selectedEmployeeId ? (
        requests.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
            이 직원의 구매 신청이 없습니다.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {requests.map((r) => {
              const action = actionFor(r.status, r.id);
              return (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 px-4 py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_CLS[r.status]}`}
                    >
                      {PURCHASE_STATUS_LABEL[r.status]}
                    </span>
                    <span className="font-medium text-brand-navy">
                      {r.itemName ?? "(품목명 없음)"}
                    </span>
                    <span className="text-gray-500">{formatKstDate(r.createdAt)}</span>
                    <span className="text-gray-700">
                      {r.quantity.toLocaleString("ko-KR")}개 · {krw(r.estimatedAmount)}
                    </span>
                    <a
                      href={r.itemUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-brand-blue hover:underline"
                    >
                      구매 링크
                    </a>
                  </div>
                  {action.href ? (
                    <Link
                      href={action.href}
                      className="shrink-0 rounded-md border border-brand-navy px-3 py-1.5 text-xs font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
                    >
                      {action.label}
                    </Link>
                  ) : (
                    <span className="shrink-0 text-xs text-gray-400">
                      {action.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <p className="mt-3 text-xs text-gray-500">
          직원을 선택하면 그 직원의 구매 신청이 상태와 함께 나타납니다. 취소·반품 등 조치는
          각 건의 버튼을 눌러 해당 화면(구매 취합·구매 반품)에서 처리합니다. (결제 전 취소는
          직원이 구매 신청 화면에서 직접 합니다.)
        </p>
      )}
    </div>
  );
}
