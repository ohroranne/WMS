// Story 2.5 — 다음 1일 자동 처리까지 남은 일수 카운트다운 카드.
// 서버 컴포넌트. daysLeft 와 nextRolloverDate(YYYY-MM-DD) 두 props.
//
// daysLeft 는 daysUntilNextRollover 의 정의상 항상 1 이상이다 —
//   - 매월 1일 KST 00:00 진입 시점에서는 새 다음달까지의 daysInMonth(28~31) 반환.
//   - 그러므로 "0일" 분기는 발생하지 않으며 본 컴포넌트도 단일 표시만 한다.

export function RolloverCountdownCard({
  daysLeft,
  nextRolloverDate,
}: {
  daysLeft: number;
  nextRolloverDate: string; // "2026-07-01"
}) {
  return (
    <section
      aria-label="자동 처리 카운트다운"
      className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
    >
      <p className="text-sm text-brand-navy">
        다음 자동 처리까지{" "}
        <span className="text-xl font-bold text-brand-blue">{daysLeft}</span>
        일 남음
      </p>
      <p className="mt-1 text-xs text-gray-500">
        다음 처리 예정일: {nextRolloverDate}
      </p>
    </section>
  );
}
