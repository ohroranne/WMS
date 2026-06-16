"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  adminEditExpense,
  adminDeleteExpense,
  type ReviewState,
} from "@/app/(admin)/admin/edit-requests/actions";
import {
  editableFieldsForCategory,
  type EditableField,
  type ExpenseCategoryValue,
} from "@/lib/domain/edit-request";

const initialState: ReviewState = { ok: false };

// 직원 내역 목록(또는 정산 화면)에서 "수정·삭제"로 지정된 대상 내역.
export type AdminTargetExpense = {
  id: string;
  category: ExpenseCategoryValue;
  categoryLabel: string;
  payerName: string;
  amount: number;
  paidAtYmd: string;
  merchant: string;
  items: string | null;
  memo: string | null;
  dinnerRound: string | null;
};

// 필드별 입력 타입·라벨(카테고리에 맞는 칸만 editableFieldsForCategory 로 골라 렌더).
const FIELD_META: Record<
  EditableField,
  { label: string; type: "text" | "number" | "date" }
> = {
  amount: { label: "금액(원)", type: "number" },
  paidAt: { label: "결제일(같은 달 안에서만)", type: "date" },
  merchant: { label: "매장·품목", type: "text" },
  items: { label: "품목", type: "text" },
  dinnerRound: { label: "회식 회차", type: "text" },
  memo: { label: "메모", type: "text" },
};

function krw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

// Story 5.1 Task 6 (D8) — 관리자 직접 수정·삭제 UI(대상 지정 후 단계).
//  - 대상은 직원 선택 목록(AdminExpensePicker) 또는 정산 화면의 "수정·삭제" 링크로 지정된다.
//  - 대상의 현재값을 채운 채, 그 카테고리에 맞는 칸만 보여준다(다 입력할 필요 없음).
//  정합성 최종 검증은 서버 액션이 실제 내역 기준으로 수행.
export function AdminDirectExpenseForm({ target }: { target: AdminTargetExpense }) {
  const [editState, editAction] = useActionState(adminEditExpense, initialState);
  const [deleteState, deleteAction] = useActionState(
    adminDeleteExpense,
    initialState,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const fields = editableFieldsForCategory(target.category);

  function defaultValueOf(field: EditableField): string | number | undefined {
    switch (field) {
      case "amount":
        return target.amount;
      case "paidAt":
        return target.paidAtYmd;
      case "merchant":
        return target.merchant;
      case "items":
        return target.items ?? "";
      case "memo":
        return target.memo ?? "";
      case "dinnerRound":
        return target.dinnerRound ?? "";
    }
  }

  const extraParts = [
    target.dinnerRound ? `회차: ${target.dinnerRound}` : null,
    target.items ? `품목: ${target.items}` : null,
    target.memo ? `메모: ${target.memo}` : null,
  ].filter(Boolean);

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      {/* 대상 요약 */}
      <div className="rounded-md border border-brand-navy/30 bg-brand-cyan/5 px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-brand-navy">수정·삭제 대상</p>
          <Link
            href="/admin/edit-requests"
            className="text-xs text-brand-blue hover:underline"
          >
            목록으로
          </Link>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-white px-2 py-0.5 text-xs text-gray-600">
            {target.categoryLabel}
          </span>
          <span className="font-medium text-brand-navy">{target.payerName}</span>
          <span className="text-gray-500">{target.paidAtYmd}</span>
          <span className="text-gray-700">{krw(target.amount)}</span>
          <span className="text-gray-700">{target.merchant}</span>
        </div>
        {extraParts.length > 0 ? (
          <p className="mt-1 text-xs text-gray-500">{extraParts.join(" · ")}</p>
        ) : null}
      </div>

      {/* ── 직접 수정 ── */}
      <form action={editAction} className="mt-4 flex flex-col gap-3">
        <input type="hidden" name="expenseId" value={target.id} />
        <p className="text-xs font-semibold text-brand-navy">직접 수정</p>

        {editState.message ? (
          <p
            role={editState.ok ? "status" : "alert"}
            className={`rounded-md px-3 py-2 text-sm ${
              editState.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
            }`}
          >
            {editState.message}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <FieldInput
              key={field}
              name={field}
              label={FIELD_META[field].label}
              type={FIELD_META[field].type}
              defaultValue={defaultValueOf(field)}
            />
          ))}
        </div>
        <p className="text-xs text-gray-500">
          현재 값이 채워져 있습니다. 바꿀 항목만 고쳐서 수정하세요(변경한 항목만 반영).
        </p>
        <div>
          <EditSubmitButton />
        </div>
      </form>

      {/* ── 직접 삭제 ── */}
      <div className="mt-5 border-t border-gray-100 pt-4">
        <p className="text-xs font-semibold text-red-700">직접 삭제</p>
        {deleteState.message ? (
          <p
            role={deleteState.ok ? "status" : "alert"}
            className={`mt-2 rounded-md px-3 py-2 text-sm ${
              deleteState.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
            }`}
          >
            {deleteState.message}
          </p>
        ) : null}
        {!confirmingDelete ? (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="mt-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            이 내역 삭제
          </button>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2">
            <span className="text-sm text-amber-900">
              삭제하면 잔액·예산이 복원됩니다. 진행할까요?
            </span>
            <form action={deleteAction}>
              <input type="hidden" name="expenseId" value={target.id} />
              <DeleteConfirmButton />
            </form>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="rounded-md px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700"
            >
              취소
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function FieldInput({
  name,
  label,
  type,
  defaultValue,
}: {
  name: string;
  label: string;
  type: "text" | "number" | "date";
  defaultValue?: string | number;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-gray-700">{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        {...(type === "number" ? { min: 1, step: 1 } : {})}
        className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
      />
    </label>
  );
}

function EditSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "수정 중…" : "직접 수정"}
    </button>
  );
}

function DeleteConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
    >
      {pending ? "삭제 중…" : "삭제"}
    </button>
  );
}
