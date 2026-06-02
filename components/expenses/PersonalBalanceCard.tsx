// 개인 간식비 잔액 카드 (Story 2.2 AC1, AC2).
// 서버 컴포넌트 — props 만 받아 렌더링. 잔액 계산은 호출 측이 도메인 함수로 수행.

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function PersonalBalanceCard({
  balanceKrw,
  grantedKrw,
  spentKrw,
  yearMonth,
  usedFallback,
}: {
  balanceKrw: number;
  grantedKrw: number;
  spentKrw: number;
  yearMonth: string;
  usedFallback: boolean;
}) {
  const grantedLabel = usedFallback
    ? `기본 지급 ${grantedKrw.toLocaleString("ko-KR")}`
    : `지급 ${grantedKrw.toLocaleString("ko-KR")}`;

  return (
    <section
      aria-label="개인 간식비 잔액"
      className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
    >
      <p className="text-xs text-gray-500">{yearMonth} 개인 간식비</p>
      <p className="mt-1 text-2xl font-bold text-brand-navy">
        남은 잔액 {formatKrw(balanceKrw)}
      </p>
      <p className="mt-1 text-xs text-gray-500">
        {grantedLabel} − 사용 {spentKrw.toLocaleString("ko-KR")}
      </p>
      {usedFallback && (
        <p className="mt-2 text-xs text-gray-500">
          ※ 자동 지급 처리 전이라 기본 월지급{" "}
          {grantedKrw.toLocaleString("ko-KR")}원을 가정해 표시합니다.
        </p>
      )}
    </section>
  );
}
