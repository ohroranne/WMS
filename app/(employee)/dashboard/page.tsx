import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { BalanceGaugeCard } from "@/components/dashboard/BalanceGaugeCard";
import { ExpiringSoonCard } from "@/components/dashboard/ExpiringSoonCard";
import { RolloverCountdownCard } from "@/components/dashboard/RolloverCountdownCard";
import { RecentPersonalExpenses } from "@/components/expenses/RecentPersonalExpenses";
import { toYearMonthKst } from "@/lib/domain/expense";
import {
  computeExpiringSoon,
  computePersonalBalance,
  daysUntilNextRollover,
  nextRolloverYearMonthKst,
} from "@/lib/domain/personal-snack";
import { getHireMonthInfoKst } from "@/lib/domain/prorate";

// Story 2.5 — 개인 대시보드 (잔액·게이지·소멸 예정액·카운트다운·최근 내역).
// 서버 컴포넌트 — 모든 데이터 서버 조회·계산. 클라이언트 컴포넌트 없음.
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.role === "ADMIN") {
    redirect("/admin");
  }

  // hireDate 는 세션 토큰에 실리지 않으므로 DB 조회로 보충.
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { hireDate: true },
  });
  if (!dbUser) {
    redirect("/login");
  }

  const now = new Date();
  const yearMonth = toYearMonthKst(now);

  // 본인 잔액 — Story 2.2/2.4 패턴 답습.
  const ledgerEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const balance = computePersonalBalance(ledgerEntries);

  // 입사월 분기 — Story 2.3 의 prorate.ts 패턴.
  const { yearMonth: hireYearMonth } = getHireMonthInfoKst(dbUser.hireDate);
  const isHireMonth = hireYearMonth === yearMonth;

  // 소멸 예정액 + 카운트다운 + 다음 처리 yearMonth (모두 도메인 함수 호출만).
  const expiringSoonKrw = computeExpiringSoon({
    balanceKrw: balance.balanceKrw,
    isHireMonth,
  });
  const daysLeft = daysUntilNextRollover(now);
  const nextRolloverDate = `${nextRolloverYearMonthKst(now)}-01`;

  // 최근 사용 내역 5건 — 기존 RecentPersonalExpenses 재사용.
  const recent = await prisma.expense.findMany({
    where: { payerId: user.id, category: "PERSONAL_SNACK" },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      id: true,
      amount: true,
      paidAt: true,
      merchant: true,
      attachments: { select: { id: true, mimeType: true }, take: 1 },
    },
  });

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          {user.name}님의 대시보드
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          잔액과 다음 자동 처리까지 남은 일수를 한눈에 확인할 수 있습니다.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:gap-4">
          <BalanceGaugeCard
            balanceKrw={balance.balanceKrw}
            yearMonth={yearMonth}
          />
          <Link
            href="/expenses/personal/new"
            className="flex h-12 items-center justify-center rounded-md bg-brand-navy text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan sm:h-14 sm:text-base"
          >
            개인 간식비 사용 등록하기
          </Link>
          <ExpiringSoonCard
            expiringSoonKrw={expiringSoonKrw}
            isHireMonth={isHireMonth}
            hireYearMonth={hireYearMonth}
          />
          <RolloverCountdownCard
            daysLeft={daysLeft}
            nextRolloverDate={nextRolloverDate}
          />
        </div>

        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-brand-navy">
              최근 사용 내역
            </h3>
            <Link
              href="/expenses/personal"
              className="text-xs text-brand-blue hover:underline"
            >
              전체 보기
            </Link>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            최근 5건만 보입니다. 전체 목록은 “사용 내역” 메뉴에서 확인할 수
            있습니다.
          </p>
          <div className="mt-3">
            <RecentPersonalExpenses recent={recent} />
          </div>
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
