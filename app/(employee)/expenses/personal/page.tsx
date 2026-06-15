import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PersonalBalanceCard } from "@/components/expenses/PersonalBalanceCard";
import { MyPersonalExpensesList } from "@/components/expenses/MyPersonalExpensesList";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

const LIST_LIMIT = 200;

// 내 개인 간식비 사용 내역 풀 목록 (Story 2.2 AC3, AC4).
// where.payerId = 로그인 사용자 강제로 본인 외 격리 (AC4).
export default async function MyPersonalExpensesPage() {
  const user = await requireUser();

  const yearMonth = toYearMonthKst(new Date());
  const ledgerEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const balance = computePersonalBalance(ledgerEntries);

  // status 필터 없음 — Story 2.6 REFUNDED 배지가 자연 등장하도록.
  const rows = await prisma.expense.findMany({
    where: {
      payerId: user.id,
      category: "PERSONAL_SNACK",
    },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: LIST_LIMIT,
    select: {
      id: true,
      amount: true,
      paidAt: true,
      merchant: true,
      memo: true,
      status: true,
      attachments: {
        select: { id: true, mimeType: true },
        take: 1,
      },
      // Story 5.1 — 검토 대기(PENDING) 요청이 있으면 "검토 중" 배지로 전환.
      editRequests: {
        where: { status: "PENDING" },
        select: { id: true },
        take: 1,
      },
    },
  });
  const items = rows.map(({ editRequests, ...rest }) => ({
    ...rest,
    hasPendingRequest: editRequests.length > 0,
  }));

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8 sm:py-10">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
              내 사용 내역
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              본인이 등록한 개인 간식비 내역입니다.
            </p>
          </div>
          <Link
            href="/expenses/personal/new"
            className="rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
          >
            등록하기
          </Link>
        </div>

        <div className="mt-6">
          <PersonalBalanceCard
            balanceKrw={balance.balanceKrw}
            grantedKrw={balance.grantedKrw}
            spentKrw={balance.spentKrw}
            yearMonth={yearMonth}
            usedFallback={balance.usedFallback}
          />
        </div>

        <section className="mt-6">
          <MyPersonalExpensesList items={items} />
          {items.length >= LIST_LIMIT && (
            <p className="mt-3 text-center text-xs text-gray-500">
              최근 {LIST_LIMIT}건만 표시됩니다.
            </p>
          )}
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
