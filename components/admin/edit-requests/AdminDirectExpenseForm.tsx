"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  adminEditExpense,
  adminDeleteExpense,
  type ReviewState,
} from "@/app/(admin)/admin/edit-requests/actions";

const initialState: ReviewState = { ok: false };

// Story 5.1 Task 6 (D8) — 관리자 직접 수정·삭제 최소 UI.
// 요청 없이 관리자가 대상 내역(expense id)을 직접 지정해 변경/삭제한다. 서버 액션·재계산은
// 요청 승인과 동일 서비스 함수를 공유한다. **풍부한 내역 브라우징 화면은 5.2 정산 대시보드가
// 소유**하므로 여기서는 식별자 기반 최소 입력만 제공한다(중복 구현 방지).
export function AdminDirectExpenseForm() {
  const [expenseId, setExpenseId] = useState("");
  const [editState, editAction] = useActionState(adminEditExpense, initialState);
  const [deleteState, deleteAction] = useActionState(
    adminDeleteExpense,
    initialState,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const idValid = expenseId.trim().length > 0;

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">
          대상 내역 ID<span className="ml-1 text-red-500">*</span>
        </span>
        <input
          type="text"
          value={expenseId}
          onChange={(e) => setExpenseId(e.target.value.trim())}
          placeholder="사용 내역 상세의 식별자(cuid)"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>
      <p className="mt-1 text-xs text-gray-500">
        내역 ID 로 대상을 지정합니다. 변경할 항목만 채워서 수정하거나, 아래에서 바로 삭제할 수 있습니다.
        (본격적인 내역 검색·선택 화면은 정산 대시보드에서 제공됩니다.)
      </p>

      {/* ── 직접 수정 ── */}
      <form action={editAction} className="mt-4 flex flex-col gap-3">
        <input type="hidden" name="expenseId" value={expenseId} />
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
          <FieldInput name="amount" label="금액(원)" type="number" />
          <FieldInput name="paidAt" label="결제일(같은 달만)" type="date" />
          <FieldInput name="merchant" label="매장·품목" type="text" />
          <FieldInput name="dinnerRound" label="회식 회차(회식비만)" type="text" />
          <FieldInput name="items" label="품목(공용비)" type="text" />
          <FieldInput name="memo" label="메모" type="text" />
        </div>
        <p className="text-xs text-gray-500">
          비워 둔 칸은 변경하지 않습니다. 최소 한 항목 이상 값을 바꿔야 수정됩니다.
        </p>
        <div>
          <EditSubmitButton disabled={!idValid} />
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
            disabled={!idValid}
            onClick={() => setConfirmingDelete(true)}
            className="mt-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            이 내역 삭제
          </button>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2">
            <span className="text-sm text-amber-900">
              삭제하면 잔액·예산이 복원됩니다. 진행할까요?
            </span>
            <form action={deleteAction}>
              <input type="hidden" name="expenseId" value={expenseId} />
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
}: {
  name: string;
  label: string;
  type: "text" | "number" | "date";
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-gray-700">{label}</span>
      <input
        name={name}
        type={type}
        {...(type === "number" ? { min: 1, step: 1 } : {})}
        className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
      />
    </label>
  );
}

function EditSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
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
