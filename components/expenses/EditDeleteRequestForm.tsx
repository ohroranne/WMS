"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  requestExpenseEdit,
  requestExpenseDelete,
  type EditRequestState,
} from "@/app/(shared)/edit-requests/actions";

const initialState: EditRequestState = { ok: false };

// 한 사용 내역 행에 붙는 본인 전용 "수정 요청 / 삭제 요청" 폼(Story 5.1, AC1·AC2).
// 기본 접힘(번거롭지 않게 — 설계 원칙). 직접 수정·삭제는 제공하지 않고 "요청"만 보낸다.
// 관리자 승인 시점에만 반영됨을 안내한다.
export type EditableExpense = {
  id: string;
  category: "PERSONAL_SNACK" | "TEAM_DINNER" | "COMMON_WELFARE";
  amount: number;
  paidAtYmd: string; // 현재 결제일 "YYYY-MM-DD" (KST)
  merchant: string;
  items: string | null;
  memo: string | null;
  dinnerRound: string | null;
};

export function EditDeleteRequestForm({ expense }: { expense: EditableExpense }) {
  const [mode, setMode] = useState<null | "edit" | "delete">(null);

  if (mode === null) {
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode("edit")}
          className="rounded-md border border-brand-navy bg-white px-3 py-1.5 text-xs font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
        >
          수정 요청
        </button>
        <button
          type="button"
          onClick={() => setMode("delete")}
          className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
        >
          삭제 요청
        </button>
      </div>
    );
  }

  return mode === "edit" ? (
    <EditForm expense={expense} onClose={() => setMode(null)} />
  ) : (
    <DeleteForm expenseId={expense.id} onClose={() => setMode(null)} />
  );
}

// ─── 수정 요청 폼 — 카테고리별 필드 프리필 + 사유 ───────────────────────────
function EditForm({
  expense,
  onClose,
}: {
  expense: EditableExpense;
  onClose: () => void;
}) {
  const [state, formAction] = useActionState(requestExpenseEdit, initialState);
  const [reason, setReason] = useState("");

  // 접수 성공 시 폼 접기(목록은 서버에서 revalidate 되어 "검토 중" 배지로 바뀜).
  useEffect(() => {
    if (state.ok) onClose();
  }, [state.ok, onClose]);

  const isTeam = expense.category === "TEAM_DINNER";
  const isCommon = expense.category === "COMMON_WELFARE";

  return (
    <form
      action={formAction}
      className="mt-3 flex flex-col gap-3 rounded-md border border-brand-navy/30 bg-brand-cyan/5 p-3"
    >
      <input type="hidden" name="expenseId" value={expense.id} />
      <p className="text-xs font-semibold text-brand-navy">내역 수정 요청</p>

      {!state.ok && state.message ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      ) : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">금액(원)</span>
        <input
          name="amount"
          type="number"
          min={1}
          step={1}
          defaultValue={expense.amount}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">결제일 (같은 달 안에서만)</span>
        <input
          name="paidAt"
          type="date"
          defaultValue={expense.paidAtYmd}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">매장·품목</span>
        <input
          name="merchant"
          type="text"
          maxLength={100}
          defaultValue={expense.merchant}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      {isCommon ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-gray-700">품목 (선택)</span>
          <input
            name="items"
            type="text"
            maxLength={200}
            defaultValue={expense.items ?? ""}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
          />
        </label>
      ) : null}

      {isTeam ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-gray-700">회식 회차</span>
          <input
            name="dinnerRound"
            type="text"
            maxLength={100}
            defaultValue={expense.dinnerRound ?? ""}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
          />
        </label>
      ) : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">메모 (선택)</span>
        <textarea
          name="memo"
          rows={2}
          maxLength={500}
          defaultValue={expense.memo ?? ""}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">
          수정 사유<span className="ml-1 text-red-500">*</span>
        </span>
        <textarea
          name="reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="예: 금액 오기재 정정"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <p className="text-xs text-gray-500">
        요청 후 관리자 승인 시점에 반영되고 잔액·예산이 재계산됩니다.
      </p>

      <div className="flex items-center gap-2">
        <SubmitButton label="수정 요청" pendingLabel="요청 중…" disabled={reason.trim().length < 1} />
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-3 py-2 text-sm text-gray-500 hover:text-gray-700"
        >
          취소
        </button>
      </div>
    </form>
  );
}

// ─── 삭제 요청 폼 — 사유만 ──────────────────────────────────────────────────
function DeleteForm({
  expenseId,
  onClose,
}: {
  expenseId: string;
  onClose: () => void;
}) {
  const [state, formAction] = useActionState(requestExpenseDelete, initialState);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (state.ok) onClose();
  }, [state.ok, onClose]);

  return (
    <form
      action={formAction}
      className="mt-3 flex flex-col gap-3 rounded-md border border-red-200 bg-red-50/40 p-3"
    >
      <input type="hidden" name="expenseId" value={expenseId} />
      <p className="text-xs font-semibold text-red-700">내역 삭제 요청</p>

      {!state.ok && state.message ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      ) : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">
          삭제 사유<span className="ml-1 text-red-500">*</span>
        </span>
        <textarea
          name="reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="예: 중복 등록, 취소된 결제 등"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <p className="text-xs text-gray-500">
        요청 후 관리자 승인 시점에 삭제되고 잔액·예산이 복원됩니다.
      </p>

      <div className="flex items-center gap-2">
        <SubmitButton
          label="삭제 요청"
          pendingLabel="요청 중…"
          disabled={reason.trim().length < 1}
          danger
        />
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-3 py-2 text-sm text-gray-500 hover:text-gray-700"
        >
          취소
        </button>
      </div>
    </form>
  );
}

function SubmitButton({
  label,
  pendingLabel,
  disabled,
  danger = false,
}: {
  label: string;
  pendingLabel: string;
  disabled: boolean;
  danger?: boolean;
}) {
  const { pending } = useFormStatus();
  const base = danger
    ? "bg-red-600 hover:bg-red-700"
    : "bg-brand-navy hover:bg-brand-blue";
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${base}`}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

// 이미 검토 대기 중인 요청이 있는 행에 노출하는 배지(버튼 대신).
export function PendingRequestBadge() {
  return (
    <span className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
      수정·삭제 요청 검토 중
    </span>
  );
}
