"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  registerPersonalRefund,
  type RegisterPersonalRefundState,
} from "@/app/(employee)/expenses/personal/actions";

// 환불 등록 폼 (Story 2.6).
// PersonalExpenseForm 패턴 답습 — useActionState + useFormStatus.
// 성공 시 페이지 전환은 Server Action 의 redirect("/expenses/personal") 가 담당.
// 따라서 본 폼은 실패 메시지만 표시하면 충분(성공 분기 없음).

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

const initialState: RegisterPersonalRefundState = { ok: false };

export function RefundForm({
  expenseId,
  originalAmount,
  originalPaidAt,
}: {
  expenseId: string;
  originalAmount: number;
  originalPaidAt: string; // YYYY-MM-DD (KST)
  merchant: string;
}) {
  const [state, formAction] = useActionState(
    registerPersonalRefund,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);

  const [photoError, setPhotoError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [refundedAtError, setRefundedAtError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [today] = useState(() => kstYmd(new Date()));

  // 언마운트·미리보기 교체 시 ObjectURL 정리(메모리 누수 방지)
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // 환불 일자 — input 의 max 만으로는 일부 브라우저에서 키보드 입력 우회 가능.
  // 문자열 비교로 충분 (YYYY-MM-DD 사전식 정렬 == 일자 정렬).
  function handleRefundedAtChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    if (!value) {
      setRefundedAtError(null);
      return;
    }
    if (value > today) {
      setRefundedAtError("환불 일자는 오늘 이후로 입력할 수 없습니다.");
    } else if (value < originalPaidAt) {
      setRefundedAtError(
        `환불 일자는 원 결제일(${originalPaidAt}) 이후여야 합니다.`,
      );
    } else {
      setRefundedAtError(null);
    }
  }

  function handleAmountChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value.trim();
    if (raw === "") {
      setAmountError(null);
      return;
    }
    const value = Number.parseInt(raw, 10);
    if (Number.isNaN(value) || value <= 0) {
      setAmountError(null);
      return;
    }
    if (value > originalAmount) {
      setAmountError(
        `환불 금액은 원 결제 금액(${originalAmount.toLocaleString("ko-KR")}원)을 초과할 수 없습니다.`,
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
      <input type="hidden" name="expenseId" value={expenseId} />

      {/* 실패 메시지만 표시 — 성공 시에는 redirect 가 폼을 언마운트시킴 */}
      {state?.ok === false && state?.message ? (
        <p
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}

      <Field label="환불 금액 (원)" htmlFor="refundAmount" required>
        <input
          id="refundAmount"
          name="refundAmount"
          type="text"
          inputMode="numeric"
          pattern="\d*"
          required
          defaultValue={originalAmount.toString()}
          placeholder={`예: ${originalAmount}`}
          onChange={handleAmountChange}
          aria-invalid={amountError ? "true" : undefined}
          aria-describedby={amountError ? "refundAmount-error" : "refundAmount-help"}
          className={inputCls}
        />
        <p id="refundAmount-help" className="mt-1 text-xs text-gray-500">
          1원 ~ {originalAmount.toLocaleString("ko-KR")}원 사이의 정수만 입력할 수 있습니다.
        </p>
        {amountError && (
          <p id="refundAmount-error" className="mt-1 text-xs text-red-600">
            {amountError}
          </p>
        )}
      </Field>

      <Field label="환불 일자" htmlFor="refundedAt" required>
        <input
          id="refundedAt"
          name="refundedAt"
          type="date"
          required
          defaultValue={today}
          min={originalPaidAt}
          max={today}
          onChange={handleRefundedAtChange}
          aria-invalid={refundedAtError ? "true" : undefined}
          aria-describedby={refundedAtError ? "refundedAt-error" : undefined}
          className={inputCls}
        />
        {refundedAtError && (
          <p id="refundedAt-error" className="mt-1 text-xs text-red-600">
            {refundedAtError}
          </p>
        )}
      </Field>

      <Field label="환불 사유 (선택)" htmlFor="reason">
        <textarea
          id="reason"
          name="reason"
          rows={2}
          maxLength={500}
          placeholder="예: 단가 오등록으로 인한 결제 취소"
          className={`${inputCls} resize-none`}
        />
      </Field>

      <Field label="환불 영수증 사진 (선택)" htmlFor="photo">
        <input
          id="photo"
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif"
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

      <div className="mt-2 flex items-center gap-2">
        <Link
          href="/expenses/personal"
          className="flex-1 rounded-md border border-gray-300 px-4 py-2.5 text-center text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
        >
          취소
        </Link>
        <SubmitButton
          disabled={
            Boolean(photoError) ||
            Boolean(amountError) ||
            Boolean(refundedAtError)
          }
        />
      </div>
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
      className="flex-1 rounded-md bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "등록 중…" : "환불 등록하기"}
    </button>
  );
}
