// Story 2.5 — "이번 달 안 쓰면 소멸할 금액" 카드.
// 서버 컴포넌트. expiringSoonKrw 와 isHireMonth/hireYearMonth 두 분기.

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function ExpiringSoonCard({
  expiringSoonKrw,
  isHireMonth,
  hireYearMonth,
}: {
  expiringSoonKrw: number;
  isHireMonth: boolean;
  hireYearMonth: string; // 입사월일 때만 의미 (예: "2026-06"). 그 외에는 미사용.
}) {
  if (isHireMonth) {
    return (
      <section
        aria-label="입사월 누적 한도 안내"
        className="rounded-lg border border-gray-200 bg-gray-50 p-4 shadow-sm"
      >
        <p className="text-sm text-gray-700">
          입사 월({hireYearMonth})은 누적 한도가 적용되지 않습니다.
        </p>
        <p className="mt-1 text-xs text-gray-500">
          누적 한도(40,000원)는 입사 익월부터 적용됩니다 (규정 7.1조).
        </p>
      </section>
    );
  }

  if (expiringSoonKrw === 0) {
    return (
      <section
        aria-label="소멸 예정 금액 없음"
        className="rounded-lg border border-gray-200 bg-gray-50 p-4 shadow-sm"
      >
        <p className="text-sm text-gray-700">
          이번 달 안 쓰면 소멸할 금액 없음 ✅
        </p>
        <p className="mt-1 text-xs text-gray-500">
          다음 1일 자동 처리 후에도 누적 한도(40,000원) 안에 들어옵니다.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="소멸 예정 금액"
      className="rounded-lg border border-red-300 bg-red-50 p-4 shadow-sm"
    >
      <p className="text-sm font-semibold text-red-700">
        ⚠ 이번 달 안 쓰면 {formatKrw(expiringSoonKrw)} 소멸
      </p>
      <p className="mt-1 text-xs text-red-700">
        다음 1일 자동 처리 시 한도 40,000원을 초과해 소멸됩니다.
      </p>
    </section>
  );
}
