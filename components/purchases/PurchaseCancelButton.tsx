"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  cancelPurchaseRequest,
  type CancelPurchaseRequestState,
} from "@/app/(employee)/purchases/actions";

// Story 4.1 — 구매 신청 취소 버튼. cancelPurchaseRequest 를 <form action> 으로 호출.
// 클릭 시 confirm 으로 사용자 확인, useFormStatus 로 진행 상태 표시.
const initialState: CancelPurchaseRequestState = { ok: false };

export function PurchaseCancelButton({ requestId }: { requestId: string }) {
  const [state, formAction] = useActionState(
    cancelPurchaseRequest,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="requestId" value={requestId} />
      <CancelSubmit />
      {state?.ok === false && state?.message ? (
        <p role="alert" className="text-xs text-red-600">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

function CancelSubmit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (
          !window.confirm(
            "이 신청을 취소하면 예약된 잔액이 복원됩니다. 취소할까요?",
          )
        ) {
          e.preventDefault();
        }
      }}
      className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "취소 중…" : "취소"}
    </button>
  );
}
