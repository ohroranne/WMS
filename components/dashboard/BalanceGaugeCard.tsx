// Story 2.5 — 개인 간식비 잔액 + 누적 한도 게이지 카드.
// 서버 컴포넌트(props 만 받음). 잔액 계산은 호출 측이 computePersonalBalance 로 수행.
// 게이지는 0~40,000 범위의 막대로, balanceKrw / PERSONAL_CAP_KRW 비율(0~100%) 폭.
import { PERSONAL_CAP_KRW } from "@/lib/domain/personal-snack";

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function BalanceGaugeCard({
  balanceKrw,
  yearMonth,
}: {
  balanceKrw: number;
  yearMonth: string;
}) {
  // 게이지 폭(%):
  //   balanceKrw === 0       → 0%   (게이지 빈 막대)
  //   balanceKrw < 0(오염)   → 0%   (음수 가드)
  //   balanceKrw === 한도    → 100% (꽉 찬 막대)
  //   balanceKrw > 한도      → 100% (초과분은 막대로 표시하지 않음)
  const pct = Math.max(
    0,
    Math.min(100, Math.round((balanceKrw / PERSONAL_CAP_KRW) * 100)),
  );
  const isAtCap = balanceKrw >= PERSONAL_CAP_KRW;
  const barColor = isAtCap ? "bg-brand-blue" : "bg-brand-cyan";

  return (
    <section
      aria-label="개인 간식비 잔액과 누적 한도 게이지"
      className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
    >
      <p className="text-xs text-gray-500">{yearMonth} 개인 간식비 잔액</p>
      <p className="mt-1 text-3xl font-bold text-brand-navy sm:text-4xl">
        {formatKrw(balanceKrw)}
      </p>
      <div className="mt-3">
        <div
          className="h-3 w-full overflow-hidden rounded-full bg-gray-100"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={PERSONAL_CAP_KRW}
          aria-valuenow={Math.min(balanceKrw, PERSONAL_CAP_KRW)}
          aria-label="누적 한도 대비 현재 잔액"
        >
          <div
            className={`h-full ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-1.5 text-xs text-gray-500">
          {formatKrw(balanceKrw)} / 누적 한도 {formatKrw(PERSONAL_CAP_KRW)}
        </p>
      </div>
    </section>
  );
}
