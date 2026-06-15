"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  carryOverPurchaseCycle,
  type CarryOverState,
} from "@/app/(admin)/admin/purchase-batches/actions";

const initialState: CarryOverState = { ok: false };

// 담당자 부재 시 이번 주기 취합을 다음 주기로 이월 (AC5).
// 신청은 그대로 REQUESTED 로 남아 다음 주기에 다시 취합된다.
export function CarryOverButton() {
  const [state, formAction] = useActionState(
    carryOverPurchaseCycle,
    initialState,
  );

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (
          !window.confirm(
            "이번 주기 취합을 다음 주기로 이월할까요? 신청은 그대로 남습니다.",
          )
        ) {
          e.preventDefault();
        }
      }}
      className="flex flex-col gap-3"
    >
      {state.ok ? (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state.message ?? "이번 주기를 다음 주기로 이월했습니다."}
        </p>
      ) : null}
      {!state.ok && state.message ? (
        <p
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="carryover-note" className="text-sm font-medium text-gray-700">
          이월 사유 (선택)
        </label>
        <input
          id="carryover-note"
          name="note"
          type="text"
          maxLength={500}
          placeholder="예: 담당자 휴가"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
        />
      </div>

      <CarryButton />
    </form>
  );
}

function CarryButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="self-start rounded-lg border border-brand-navy px-4 py-2.5 text-sm font-semibold text-brand-navy transition-colors hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "이월 중…" : "이번 주기 이월"}
    </button>
  );
}
