"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  createPersonalExpense,
  type CreatePersonalExpenseState,
} from "@/app/(employee)/expenses/personal/actions";

// 클라이언트 1차 검증 (서버 경계에서 다시 검증한다 — 클라이언트만 믿지 않음).
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const MAX_BYTES = 10 * 1024 * 1024;

function kstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

const initialState: CreatePersonalExpenseState = { ok: false };

export function PersonalExpenseForm({
  balanceKrw,
}: {
  balanceKrw: number;
}) {
  const [state, formAction] = useActionState(
    createPersonalExpense,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [photoError, setPhotoError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [today] = useState(() => kstYmd(new Date()));

  // 등록 성공 시 폼 리셋 + 미리보기 정리
  useEffect(() => {
    if (state?.ok === true) {
      formRef.current?.reset();
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      setPhotoError(null);
      setAmountError(null);
    }
    // previewUrl 은 cleanup 안에서만 참조하므로 deps 에 넣지 않아도 무방하지만,
    // 일관성 위해 비교 트리거는 ok 변화로만 잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.ok]);

  // 언마운트 시 마지막 미리보기 정리(메모리 누수 방지)
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleAmountChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value.trim();
    if (raw === "") {
      setAmountError(null);
      return;
    }
    // 클라이언트 1차 검증 — 서버 액션이 진실의 단일 기준(정수·범위·잔액 재검증).
    const value = Number.parseInt(raw, 10);
    if (Number.isNaN(value) || value <= 0) {
      setAmountError(null);
      return;
    }
    if (value > balanceKrw) {
      setAmountError(
        `가용 잔액(${balanceKrw.toLocaleString("ko-KR")}원) 을 초과합니다.`,
      );
    } else {
      setAmountError(null);
    }
  }

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (!file) {
      setPhotoError(null);
      return;
    }
    if (!ALLOWED_MIME.has(file.type)) {
      setPhotoError("지원하지 않는 이미지 형식입니다. (JPG/PNG/WebP/HEIC)");
      return;
    }
    if (file.size > MAX_BYTES) {
      setPhotoError("사진 용량은 10MB 이하만 업로드할 수 있습니다.");
      return;
    }
    setPhotoError(null);
    setPreviewUrl(URL.createObjectURL(file));
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-4"
      noValidate
    >
      {/* 결과 토스트 */}
      {state?.ok === true && (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state?.message ?? "사용 내역이 등록되었습니다."}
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

      <Field label="결제 금액 (원)" htmlFor="amount" required>
        <input
          id="amount"
          name="amount"
          type="number"
          inputMode="numeric"
          pattern="\d*"
          min={1}
          step={1}
          required
          placeholder="예: 12000"
          onChange={handleAmountChange}
          aria-invalid={amountError ? "true" : undefined}
          aria-describedby={amountError ? "amount-error" : undefined}
          className={inputCls}
        />
        {amountError && (
          <p id="amount-error" className="mt-1 text-xs text-red-600">
            {amountError}
          </p>
        )}
      </Field>

      <Field label="결제 일자" htmlFor="paidAt" required>
        <input
          id="paidAt"
          name="paidAt"
          type="date"
          required
          defaultValue={today}
          min="2020-01-01"
          max={today}
          className={inputCls}
        />
      </Field>

      <Field label="매장·품목" htmlFor="merchant" required>
        <input
          id="merchant"
          name="merchant"
          type="text"
          required
          maxLength={100}
          placeholder="예: GS25 강남점 / 삼각김밥 외"
          className={inputCls}
        />
      </Field>

      <Field label="메모 (선택)" htmlFor="memo">
        <textarea
          id="memo"
          name="memo"
          rows={2}
          maxLength={500}
          className={`${inputCls} resize-none`}
        />
      </Field>

      <Field label="영수증+물품 사진" htmlFor="photo" required>
        <input
          ref={fileInputRef}
          id="photo"
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif"
          required
          onChange={handlePhotoChange}
          className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-navy file:px-3 file:py-2 file:text-white file:hover:bg-brand-blue"
        />
        {photoError && (
          <p className="mt-1 text-xs text-red-600">{photoError}</p>
        )}
        {previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="첨부 사진 미리보기"
            className="mt-3 max-h-56 w-auto rounded border border-gray-200 object-contain"
          />
        )}
      </Field>

      <SubmitButton disabled={Boolean(photoError) || Boolean(amountError)} />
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
      {pending ? "등록 중…" : "등록"}
    </button>
  );
}
