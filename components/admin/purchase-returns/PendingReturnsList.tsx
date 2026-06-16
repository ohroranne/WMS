"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  finalizePurchaseReturn,
  rejectPurchaseReturn,
  type FinalizeReturnState,
  type RejectReturnState,
} from "@/app/(admin)/admin/purchase-returns/actions";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif";

export type PendingReturnItem = {
  id: string;
  requesterName: string;
  itemUrl: string;
  paidAmount: number | null;
  reason: string | null;
  requestedAt: Date | null;
  photos: { id: string }[];
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function formatKstDateTime(d: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

// Story 4.4 — 반품 요청 대기(경로 A) 목록(관리자·클라이언트). 각 행에 확정·반려 폼.
// 확정은 잔액 복원(되돌리기 어려움)이라 인라인 2차 확인을 거친다(D1 2단계 보장).
export function PendingReturnsList({
  items,
  highlightId,
}: {
  items: PendingReturnItem[];
  highlightId?: string;
}) {
  if (items.length === 0) {
    return (
      <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
        현재 확정 대기 중인 반품 요청이 없습니다.
      </p>
    );
  }
  return (
    <ul className="mt-3 flex flex-col gap-3">
      {items.map((item) => (
        <PendingReturnRow
          key={item.id}
          item={item}
          highlighted={item.id === highlightId}
        />
      ))}
    </ul>
  );
}

function PendingReturnRow({
  item,
  highlighted,
}: {
  item: PendingReturnItem;
  highlighted?: boolean;
}) {
  const [finalizeState, finalizeAction] = useActionState(
    finalizePurchaseReturn,
    { ok: false } as FinalizeReturnState,
  );
  const [rejectState, rejectAction] = useActionState(rejectPurchaseReturn, {
    ok: false,
  } as RejectReturnState);
  const [confirming, setConfirming] = useState(false);
  const [showReject, setShowReject] = useState(false);

  return (
    <li
      {...(highlighted ? { id: "target-return" } : {})}
      className={`rounded-lg border bg-white p-4 shadow-sm ${
        highlighted ? "border-brand-navy ring-2 ring-brand-cyan/40" : "border-gray-200"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-brand-navy">
          {item.requesterName}
        </span>
        <a
          href={item.itemUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="max-w-[16rem] truncate text-sm text-brand-blue underline"
          title={item.itemUrl}
        >
          {hostOf(item.itemUrl)}
        </a>
        {item.paidAmount != null ? (
          <span className="text-sm text-gray-600">
            결제 {item.paidAmount.toLocaleString("ko-KR")}원
          </span>
        ) : null}
      </div>

      {item.requestedAt ? (
        <p className="mt-1 text-xs text-gray-400">
          요청일 {formatKstDateTime(item.requestedAt)}
        </p>
      ) : null}
      {item.reason ? (
        <p className="mt-1 text-sm text-gray-700">사유: {item.reason}</p>
      ) : null}

      {item.photos.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.photos.map((p, i) => (
            <a
              key={p.id}
              href={`/api/files/${p.id}`}
              target="_blank"
              rel="noopener noreferrer"
              title={`반품 사진 ${i + 1} 크게 보기`}
              className="block h-16 w-16 overflow-hidden rounded border border-gray-200 hover:opacity-90"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/files/${p.id}`}
                alt={`반품 사진 ${i + 1}`}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </a>
          ))}
        </div>
      ) : null}

      {finalizeState.message ? (
        <p
          role={finalizeState.ok ? "status" : "alert"}
          className={`mt-2 rounded-md px-3 py-2 text-sm ${
            finalizeState.ok
              ? "bg-green-50 text-green-800"
              : "bg-red-50 text-red-800"
          }`}
        >
          {finalizeState.message}
        </p>
      ) : null}
      {rejectState.message ? (
        <p
          role={rejectState.ok ? "status" : "alert"}
          className={`mt-2 rounded-md px-3 py-2 text-sm ${
            rejectState.ok
              ? "bg-green-50 text-green-800"
              : "bg-red-50 text-red-800"
          }`}
        >
          {rejectState.message}
        </p>
      ) : null}

      {/* 확정 폼 — 선택 관리자 메모·사진 추가 + 인라인 2차 확인. */}
      <form action={finalizeAction} className="mt-3 flex flex-col gap-2">
        <input type="hidden" name="requestId" value={item.id} />
        <textarea
          name="reason"
          rows={2}
          maxLength={500}
          placeholder="확정 메모(선택) — 비우면 신청자 사유가 유지됩니다."
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
        <input
          name="returnPhoto"
          type="file"
          accept={ACCEPT}
          multiple
          className="text-xs text-gray-600"
        />
        {!confirming ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue"
            >
              반품 확정 (잔액 복원)
            </button>
            <button
              type="button"
              onClick={() => setShowReject((v) => !v)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              반려
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2">
            <span className="text-sm text-amber-900">
              확정하면 잔액이 복원됩니다. 진행할까요?
            </span>
            <FinalizeConfirmButton />
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700"
            >
              취소
            </button>
          </div>
        )}
      </form>

      {/* 반려 폼 — 선택 사유. */}
      {showReject ? (
        <form action={rejectAction} className="mt-2 flex flex-col gap-2 rounded-md bg-gray-50 p-3">
          <input type="hidden" name="requestId" value={item.id} />
          <textarea
            name="reason"
            rows={2}
            maxLength={500}
            placeholder="반려 사유(선택)"
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
          />
          <div className="flex gap-2">
            <RejectConfirmButton />
            <button
              type="button"
              onClick={() => setShowReject(false)}
              className="rounded-md px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700"
            >
              닫기
            </button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function FinalizeConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-brand-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-blue disabled:opacity-60"
    >
      {pending ? "확정 중…" : "확정"}
    </button>
  );
}

function RejectConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-gray-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-gray-700 disabled:opacity-60"
    >
      {pending ? "반려 중…" : "반려 확정"}
    </button>
  );
}
