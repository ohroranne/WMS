"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  createPurchaseRequest,
  type CreatePurchaseRequestState,
} from "@/app/(employee)/purchases/actions";

// Story 4.1 — 온라인 구매 신청 폼. PersonalExpenseForm 패턴(useActionState·useFormStatus·
// 성공 시 reset·클라이언트 1차 검증) 답습. 사진 첨부 없음(영수증은 관리자 결제 단계 4.2).
const initialState: CreatePurchaseRequestState = { ok: false };

export function PurchaseRequestForm({
  availableBalanceKrw,
}: {
  availableBalanceKrw: number;
}) {
  const [state, formAction] = useActionState(
    createPurchaseRequest,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [amountError, setAmountError] = useState<string | null>(null);

  // 신청 성공 시 폼 리셋.
  useEffect(() => {
    if (state?.ok === true) {
      formRef.current?.reset();
      setAmountError(null);
    }
  }, [state?.ok]);

  function handleAmountChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value.trim();
    if (raw === "") {
      setAmountError(null);
      return;
    }
    // 클라이언트 1차 검증 — 서버 액션이 진실의 단일 기준(잔액 재검증).
    const value = Number.parseInt(raw, 10);
    if (Number.isNaN(value) || value <= 0) {
      setAmountError(null);
      return;
    }
    if (value > availableBalanceKrw) {
      setAmountError(
        `가용 잔액(${availableBalanceKrw.toLocaleString("ko-KR")}원) 을 초과합니다.`,
      );
    } else {
      setAmountError(null);
    }
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-4"
      noValidate
    >
      {state?.ok === true && (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state?.message ?? "구매 신청이 접수되었습니다."}
        </p>
      )}
      {state?.ok === false && state?.message ? (
        <p
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}

      <Field label="품목명" htmlFor="itemName" required>
        <input
          id="itemName"
          name="itemName"
          type="text"
          required
          maxLength={200}
          placeholder="예: 엠오이칼 레몬 무가당 캔디"
          className={inputCls}
        />
      </Field>

      <Field label="구매 링크" htmlFor="itemUrl" required>
        <input
          id="itemUrl"
          name="itemUrl"
          type="url"
          required
          maxLength={2000}
          placeholder="예: https://www.coupang.com/vp/products/..."
          className={inputCls}
        />
      </Field>

      <Field label="수량 (개)" htmlFor="quantity" required>
        <input
          id="quantity"
          name="quantity"
          type="number"
          inputMode="numeric"
          pattern="\d*"
          min={1}
          step={1}
          required
          placeholder="예: 2"
          className={inputCls}
        />
      </Field>

      <Field label="예상 결제 금액 (원)" htmlFor="estimatedAmount" required>
        <input
          id="estimatedAmount"
          name="estimatedAmount"
          type="number"
          inputMode="numeric"
          pattern="\d*"
          min={1}
          step={1}
          required
          placeholder="예: 12000"
          onChange={handleAmountChange}
          aria-invalid={amountError ? "true" : undefined}
          aria-describedby={amountError ? "estimatedAmount-error" : undefined}
          className={inputCls}
        />
        {amountError && (
          <p id="estimatedAmount-error" className="mt-1 text-xs text-red-600">
            {amountError}
          </p>
        )}
        <p className="mt-1 text-xs text-gray-500">
          신청하면 이 금액만큼 개인 간식비 잔액이 예약(보류)됩니다. 취소하면 복원됩니다.
        </p>
      </Field>

      <SubmitButton disabled={Boolean(amountError)} />
    </form>
  );
}

const inputCls =
  "block w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan";

function Field({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-brand-navy">
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}

function SubmitButton({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  const isDisabled = pending || disabled;
  return (
    <button
      type="submit"
      disabled={isDisabled}
      className="mt-2 w-full rounded-md bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "신청 중…" : "구매 신청하기"}
    </button>
  );
}
