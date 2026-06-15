"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  payPurchaseBatch,
  type PayBatchState,
} from "@/app/(admin)/admin/purchase-batches/actions";

const initialState: PayBatchState = { ok: false };

export type BatchRequest = {
  id: string;
  itemUrl: string;
  quantity: number;
  estimatedAmount: number;
};

export type BatchGroup = {
  requesterId: string;
  requesterName: string;
  subtotalEstimated: number;
  requests: BatchRequest[];
};

// 클라이언트 행별 상태 — 기본값(포함 true, 실제액=예상액)은 미저장 시 자동 적용.
type RowOverride = { checked?: boolean; amount?: string };

// 일괄 결제 폼 (AC3·4) — 신청 행별 포함 체크 + 실제 결제액 입력 + 영수증 첨부.
// 체크된 행을 items JSON 숨김 input 으로 직렬화해 payPurchaseBatch 로 전송한다.
export function BatchPaymentForm({ groups }: { groups: BatchGroup[] }) {
  const [state, formAction] = useActionState(payPurchaseBatch, initialState);
  const [rows, setRows] = useState<Record<string, RowOverride>>({});
  // AC3: 영수증 최소 1장 필수 — 미선택 시 제출 차단(서버도 동일 가드).
  const [receiptCount, setReceiptCount] = useState(0);

  function isChecked(r: BatchRequest): boolean {
    return rows[r.id]?.checked ?? true;
  }
  function amountStr(r: BatchRequest): string {
    return rows[r.id]?.amount ?? String(r.estimatedAmount);
  }
  function setChecked(id: string, checked: boolean) {
    setRows((p) => ({ ...p, [id]: { ...p[id], checked } }));
  }
  function setAmount(id: string, amount: string) {
    setRows((p) => ({ ...p, [id]: { ...p[id], amount } }));
  }

  // 선택 행을 순회하며 items 페이로드·합계·유효성 계산(groups 가 단일 진실 — 결제 후 사라진 행 누수 없음).
  const items: { requestId: string; actualAmount: number }[] = [];
  let total = 0;
  let anyInvalid = false;
  for (const g of groups) {
    for (const r of g.requests) {
      if (!isChecked(r)) continue;
      const raw = amountStr(r).trim();
      const n = Number.parseInt(raw, 10);
      if (!/^\d+$/.test(raw) || Number.isNaN(n) || n < 1) {
        anyInvalid = true;
        continue;
      }
      items.push({ requestId: r.id, actualAmount: n });
      total += n;
    }
  }
  const canSubmit = items.length >= 1 && !anyInvalid && receiptCount >= 1;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="items" value={JSON.stringify(items)} />

      {state.ok ? (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state.message ?? "일괄 결제를 완료했습니다."}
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

      <div className="flex flex-col gap-4">
        {groups.map((g) => (
          <div
            key={g.requesterId}
            className="rounded-lg border border-gray-200 bg-white p-4"
          >
            <p className="font-semibold text-brand-navy">
              {g.requesterName}
              <span className="ml-2 text-sm font-normal text-gray-500">
                예상 소계 {g.subtotalEstimated.toLocaleString("ko-KR")}원
              </span>
            </p>
            <ul className="mt-3 flex flex-col gap-3">
              {g.requests.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-3"
                >
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={isChecked(r)}
                      onChange={(e) => setChecked(r.id, e.target.checked)}
                      className="h-4 w-4 accent-brand-navy"
                    />
                    포함
                  </label>
                  <a
                    href={r.itemUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="max-w-[16rem] truncate text-sm text-brand-blue underline"
                  >
                    {r.itemUrl}
                  </a>
                  <span className="text-sm text-gray-500">
                    수량 {r.quantity}
                  </span>
                  <span className="text-sm text-gray-500">
                    예상 {r.estimatedAmount.toLocaleString("ko-KR")}원
                  </span>
                  <label className="ml-auto flex items-center gap-1.5 text-sm">
                    실제 결제액
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={amountStr(r)}
                      disabled={!isChecked(r)}
                      onChange={(e) => setAmount(r.id, e.target.value)}
                      className="w-32 rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan disabled:bg-gray-100"
                    />
                    원
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="receipts" className="text-sm font-medium text-gray-700">
          영수증·주문 내역 사진 (여러 장 가능)
        </label>
        <input
          id="receipts"
          name="receipts"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif"
          multiple
          onChange={(e) => setReceiptCount(e.target.files?.length ?? 0)}
          className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-navy file:px-3 file:py-2 file:text-white file:hover:bg-brand-blue"
        />
        {receiptCount === 0 ? (
          <p className="text-xs text-gray-500">
            결제 증빙을 위해 영수증·주문 내역 사진을 최소 1장 첨부해야 합니다.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="note" className="text-sm font-medium text-gray-700">
          메모 (선택)
        </label>
        <textarea
          id="note"
          name="note"
          rows={2}
          maxLength={500}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
        />
      </div>

      <div className="flex items-center justify-between border-t border-gray-200 pt-4">
        <p className="text-sm text-gray-600">
          선택 {items.length}건 · 실제 결제액 합계{" "}
          <span className="font-semibold text-brand-navy">
            {total.toLocaleString("ko-KR")}원
          </span>
        </p>
        <PayButton disabled={!canSubmit} />
      </div>
    </form>
  );
}

function PayButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="rounded-lg bg-brand-navy px-5 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "결제 처리 중…" : "일괄 결제"}
    </button>
  );
}
