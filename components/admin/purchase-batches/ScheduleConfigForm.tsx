"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  updateScheduleConfig,
  type ScheduleConfigState,
} from "@/app/(admin)/admin/purchase-batches/actions";
import { WEEKDAY_LABEL } from "@/lib/domain/purchase-batch";

const initialState: ScheduleConfigState = { ok: false };

// 정기 취합 일정 설정 폼 (AC1) — 요일 select + 마감 시각 time input.
export function ScheduleConfigForm({
  weekday,
  cutoffTime,
  nextCutoffLabel,
}: {
  weekday: number;
  cutoffTime: string;
  nextCutoffLabel: string;
}) {
  const [state, formAction] = useActionState(updateScheduleConfig, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <p className="text-sm text-gray-600">
        다음 마감 예정:{" "}
        <span className="font-semibold text-brand-navy">{nextCutoffLabel}</span>
      </p>

      {state.ok ? (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state.message ?? "취합 일정을 저장했습니다."}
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

      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="weekday" className="text-sm font-medium text-gray-700">
            취합 요일
          </label>
          <select
            id="weekday"
            name="weekday"
            defaultValue={String(weekday)}
            className="rounded-lg border border-gray-300 bg-white px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          >
            {WEEKDAY_LABEL.map((label, idx) => (
              <option key={idx} value={String(idx)}>
                {label}요일
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="cutoffTime"
            className="text-sm font-medium text-gray-700"
          >
            마감 시각
          </label>
          <input
            id="cutoffTime"
            name="cutoffTime"
            type="time"
            required
            defaultValue={cutoffTime}
            className="rounded-lg border border-gray-300 px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          />
        </div>
      </div>

      <SaveButton />
    </form>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="self-start rounded-lg bg-brand-navy px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "저장 중…" : "일정 저장"}
    </button>
  );
}
