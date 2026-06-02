"use client";

import { useState, useTransition } from "react";
import { runMonthlyRolloverNow } from "@/app/(admin)/admin/actions";

// Story 2.4 — 관리자 [지금 재실행] 버튼. pending 표시 + 결과 피드백.
// 멱등 보호는 서비스가 책임 — alreadyProcessed=true 면 "이미 처리되어..." 피드백.
export function RolloverRerunButton() {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setFeedback(null);
            const result = await runMonthlyRolloverNow();
            if (result.ok && result.alreadyProcessed) {
              setFeedback(
                "이미 처리되어 있어 추가 변경 없이 종료했습니다.",
              );
            } else if (result.ok) {
              setFeedback(
                `처리 완료: ${result.detail.headcount}명 · 총 지급 ${result.detail.totalGrant.toLocaleString("ko-KR")}원`,
              );
            } else {
              setFeedback(`실패: ${result.message}`);
            }
          })
        }
        className="rounded-md bg-brand-blue px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending ? "처리 중..." : "지금 재실행"}
      </button>
      {feedback ? (
        <p className="mt-2 text-xs text-gray-700" role="status">
          {feedback}
        </p>
      ) : null}
    </div>
  );
}
