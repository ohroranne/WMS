"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  finalizePurchaseReturn,
  type FinalizeReturnState,
} from "@/app/(admin)/admin/purchase-returns/actions";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif";

export type ReturnCandidate = {
  id: string;
  requesterName: string;
  itemName: string | null;
  quantity: number;
  paidAmount: number | null;
  statusLabel: string;
};

// Story 4.4 — 관리자 단독 반품 폼(경로 B). 신청자 요청 없이 결제완료·수령확인 후보를
// 골라 사유(필수)·증빙(선택)을 입력하고 인라인 2차 확인 후 finalizePurchaseReturn.
export function AdminReturnForm({
  candidates,
  initialSelectedId,
}: {
  candidates: ReturnCandidate[];
  initialSelectedId?: string;
}) {
  const [state, formAction] = useActionState(finalizePurchaseReturn, {
    ok: false,
  } as FinalizeReturnState);
  // 딥링크(구매 현황의 "반품 처리")로 들어오면 해당 후보를 미리 선택한다.
  const [selectedId, setSelectedId] = useState(
    initialSelectedId && candidates.some((c) => c.id === initialSelectedId)
      ? initialSelectedId
      : "",
  );
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);

  const canConfirm = selectedId !== "" && reason.trim().length >= 1;

  return (
    <form
      id="admin-return-form"
      action={formAction}
      className={`mt-3 flex flex-col gap-3 rounded-lg border bg-white p-4 shadow-sm ${
        selectedId && selectedId === initialSelectedId
          ? "border-brand-navy ring-2 ring-brand-cyan/40"
          : "border-gray-200"
      }`}
    >
      <input type="hidden" name="requestId" value={selectedId} />

      {state.message ? (
        <p
          role={state.ok ? "status" : "alert"}
          className={`rounded-md px-3 py-2 text-sm ${
            state.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {state.message}
        </p>
      ) : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">대상 신청 선택</span>
        <select
          value={selectedId}
          onChange={(e) => {
            setSelectedId(e.target.value);
            setConfirming(false);
          }}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        >
          <option value="">— 후보를 선택하세요 —</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.requesterName} · {c.itemName ?? "(품목명 없음)"} ·{" "}
              {c.quantity.toLocaleString("ko-KR")}개 ·{" "}
              {c.paidAmount != null
                ? `${c.paidAmount.toLocaleString("ko-KR")}원`
                : "금액 미상"}{" "}
              ({c.statusLabel})
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">
          반품 사유<span className="ml-1 text-red-500">*</span>
        </span>
        <textarea
          name="reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="예: 불량/파손 확인, 미수령 처리 등"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">반품 증빙 사진 (선택)</span>
        <input
          name="returnPhoto"
          type="file"
          accept={ACCEPT}
          multiple
          className="text-xs text-gray-600"
        />
      </label>

      {!confirming ? (
        <button
          type="button"
          disabled={!canConfirm}
          onClick={() => setConfirming(true)}
          className="self-start rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
        >
          반품 처리 (잔액 복원)
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2">
          <span className="text-sm text-amber-900">
            선택한 신청을 반품 처리하면 잔액이 복원됩니다. 진행할까요?
          </span>
          <ConfirmButton />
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
  );
}

function ConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-brand-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-blue disabled:opacity-60"
    >
      {pending ? "처리 중…" : "확정"}
    </button>
  );
}
