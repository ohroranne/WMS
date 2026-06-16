"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  closeMonth,
  reopenMonth,
  type MonthCloseState,
} from "@/app/(admin)/admin/settlement/actions";

// Story 5.3 — 정산 대시보드 월 마감/해제 컨트롤(관리자·클라이언트).
// OPEN: "마감" 버튼 + (미해결 건 있으면) 경고 요약 후 인라인 2차 확인(AC5).
// CLOSED: 마감 배지(마감자·마감 시각) + "마감 해제" 버튼(AC6).
// 5.2 컴포넌트(PendingReturnsList 등)의 useActionState + 인라인 확인·메시지 패턴 답습.

export type MonthCloseControlProps = {
  yearMonth: string;
  isClosed: boolean;
  closedByName: string | null;
  closedAt: string | null; // 서버에서 포맷한 KST 문자열(직렬화 안전)
  // 마감 전 경고 집계(AC5) — 0 이면 경고에 표시하지 않는다.
  missingEvidenceCount: number; // 영수증·참석자 명단 누락
  unreceivedCount: number; // 온라인 구매 수령 미확인
  duplicateCount: number; // 중복 의심 그룹
  pendingRequestCount: number; // 미처리(PENDING) 수정·삭제 요청
};

function buildWarnings(p: MonthCloseControlProps): string[] {
  const out: string[] = [];
  if (p.missingEvidenceCount > 0) out.push(`영수증·명단 누락 ${p.missingEvidenceCount}건`);
  if (p.unreceivedCount > 0) out.push(`수령 미확인 ${p.unreceivedCount}건`);
  if (p.duplicateCount > 0) out.push(`중복 의심 ${p.duplicateCount}건`);
  if (p.pendingRequestCount > 0) out.push(`미처리 요청 ${p.pendingRequestCount}건`);
  return out;
}

export function MonthCloseControl(props: MonthCloseControlProps) {
  const { yearMonth, isClosed, closedByName, closedAt } = props;

  const [closeState, closeAction] = useActionState(closeMonth, {
    ok: false,
  } as MonthCloseState);
  const [reopenState, reopenAction] = useActionState(reopenMonth, {
    ok: false,
  } as MonthCloseState);
  const [confirming, setConfirming] = useState(false);

  const warnings = buildWarnings(props);
  const message = isClosed ? reopenState.message : closeState.message;
  const messageOk = isClosed ? reopenState.ok : closeState.ok;

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
      {isClosed ? (
        // ── CLOSED: 마감 배지 + 해제 버튼 ──
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex w-fit items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800">
              ✓ {yearMonth} 마감됨
            </span>
            <span className="text-xs text-gray-500">
              {closedByName ? `${closedByName} · ` : ""}
              {closedAt ?? ""}
            </span>
          </div>
          <form action={reopenAction}>
            <input type="hidden" name="yearMonth" value={yearMonth} />
            <ReopenButton />
          </form>
        </div>
      ) : (
        // ── OPEN: 마감 버튼 + 경고 요약 + 인라인 2차 확인 ──
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-gray-600">
              {yearMonth} 정산이 끝났다면 이 달을 마감해 변경을 잠글 수 있습니다.
            </span>
            {!confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
              >
                {yearMonth} 마감
              </button>
            ) : null}
          </div>

          {confirming ? (
            <form
              action={closeAction}
              className="flex flex-col gap-2 rounded-md bg-amber-50 px-3 py-3"
            >
              <input type="hidden" name="yearMonth" value={yearMonth} />
              {warnings.length > 0 ? (
                <p className="text-sm text-amber-900">
                  {warnings.join(", ")}이 있습니다. 그래도 {yearMonth}월을
                  마감하시겠습니까?
                </p>
              ) : (
                <p className="text-sm text-amber-900">
                  {yearMonth}월을 마감하면 이 달의 등록·수정·삭제가 잠깁니다.
                  진행할까요?
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <CloseButton />
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-md px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700"
                >
                  취소
                </button>
              </div>
            </form>
          ) : null}
        </div>
      )}

      {message ? (
        <p
          role={messageOk ? "status" : "alert"}
          className={`mt-2 rounded-md px-3 py-2 text-sm ${
            messageOk ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

function CloseButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-brand-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-blue disabled:opacity-60"
    >
      {pending ? "마감 중…" : "마감 확정"}
    </button>
  );
}

function ReopenButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
    >
      {pending ? "해제 중…" : "마감 해제"}
    </button>
  );
}
