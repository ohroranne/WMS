"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  reviewEditRequest,
  type ReviewState,
} from "@/app/(admin)/admin/edit-requests/actions";

export type EditDiffRow = { label: string; before: string; after: string };

export type PendingEditItem = {
  id: string;
  typeLabel: string; // "수정" | "삭제"
  isDelete: boolean;
  reason: string;
  createdAt: Date;
  requesterName: string;
  categoryLabel: string;
  payerName: string;
  amount: number;
  paidAtYmd: string;
  merchant: string;
  detail: string; // 회차/품목/메모 요약(한 줄)
  diff: EditDiffRow[]; // EDIT 요청의 변경 제안(전→후). DELETE 는 빈 배열.
};

function formatKstDateTime(d: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

// Story 5.1 — 관리자 수정·삭제 요청 대기 목록(클라이언트). 각 행에 승인/반려 폼.
// 승인은 잔액·예산 재계산(되돌리기 어려움)이라 인라인 2차 확인을 거친다(4.4 답습).
export function PendingEditRequestsList({ items }: { items: PendingEditItem[] }) {
  if (items.length === 0) {
    return (
      <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
        현재 검토 대기 중인 수정·삭제 요청이 없습니다.
      </p>
    );
  }
  return (
    <ul className="mt-3 flex flex-col gap-3">
      {items.map((item) => (
        <PendingEditRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

function PendingEditRow({ item }: { item: PendingEditItem }) {
  const [approveState, approveAction] = useActionState(reviewEditRequest, {
    ok: false,
  } as ReviewState);
  const [rejectState, rejectAction] = useActionState(reviewEditRequest, {
    ok: false,
  } as ReviewState);
  const [confirming, setConfirming] = useState(false);

  return (
    <li className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-brand-navy">
          <span
            className={`mr-2 rounded-full px-2 py-0.5 text-xs ${
              item.isDelete
                ? "bg-red-50 text-red-700"
                : "bg-brand-cyan/15 text-brand-navy"
            }`}
          >
            {item.typeLabel} 요청
          </span>
          {item.categoryLabel} · {item.payerName}
        </span>
        <span className="text-sm text-gray-600">
          {item.amount.toLocaleString("ko-KR")}원 · {item.paidAtYmd}
        </span>
      </div>

      <p className="mt-1 text-sm text-gray-700">{item.merchant}</p>
      {item.detail ? (
        <p className="mt-0.5 text-xs text-gray-500">{item.detail}</p>
      ) : null}
      <p className="mt-1 text-xs text-gray-400">
        요청자 {item.requesterName} · {formatKstDateTime(item.createdAt)}
      </p>

      <p className="mt-2 rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
        사유: {item.reason}
      </p>

      {/* 수정 제안 diff(전 → 후) */}
      {item.diff.length > 0 ? (
        <div className="mt-2 overflow-hidden rounded-md border border-gray-200">
          <table className="w-full text-xs">
            <tbody>
              {item.diff.map((d) => (
                <tr key={d.label} className="border-b border-gray-100 last:border-0">
                  <td className="bg-gray-50 px-2 py-1.5 font-medium text-gray-600">
                    {d.label}
                  </td>
                  <td className="px-2 py-1.5 text-gray-400 line-through">
                    {d.before || "—"}
                  </td>
                  <td className="px-2 py-1.5 font-medium text-brand-navy">
                    → {d.after || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {approveState.message ? (
        <p
          role={approveState.ok ? "status" : "alert"}
          className={`mt-2 rounded-md px-3 py-2 text-sm ${
            approveState.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {approveState.message}
        </p>
      ) : null}
      {rejectState.message ? (
        <p
          role={rejectState.ok ? "status" : "alert"}
          className={`mt-2 rounded-md px-3 py-2 text-sm ${
            rejectState.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {rejectState.message}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!confirming ? (
          <>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue"
            >
              {item.isDelete ? "삭제 승인" : "수정 승인"}
            </button>
            <form action={rejectAction}>
              <input type="hidden" name="requestId" value={item.id} />
              <input type="hidden" name="decision" value="REJECT" />
              <RejectButton />
            </form>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2">
            <span className="text-sm text-amber-900">
              승인하면 변경이 반영되고 잔액·예산이 재계산됩니다. 진행할까요?
            </span>
            <form action={approveAction}>
              <input type="hidden" name="requestId" value={item.id} />
              <input type="hidden" name="decision" value="APPROVE" />
              <ApproveConfirmButton />
            </form>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700"
            >
              취소
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

function ApproveConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-brand-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-blue disabled:opacity-60"
    >
      {pending ? "처리 중…" : "승인"}
    </button>
  );
}

function RejectButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-60"
    >
      {pending ? "반려 중…" : "반려"}
    </button>
  );
}
