import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { TeamDinnerExpensesList } from "@/components/expenses/TeamDinnerExpensesList";

const LIST_LIMIT = 200;

// Story 3.2 AC5 — 회식비 사용 내역 공유 조회 (전 직원, payerId 필터 없음 — FR13).
export default async function TeamDinnerExpensesPage() {
  const user = await requireUser();

  const rows = await prisma.expense.findMany({
    where: { category: "TEAM_DINNER" },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: LIST_LIMIT,
    select: {
      id: true,
      amount: true,
      paidAt: true,
      merchant: true,
      memo: true,
      dinnerRound: true,
      status: true,
      payerId: true,
      payer: { select: { name: true } },
      attachments: {
        select: { id: true, mimeType: true },
        take: 1,
      },
      attendees: {
        select: { name: true },
        orderBy: { createdAt: "asc" },
      },
      // Story 5.1 — 검토 대기(PENDING) 요청 여부.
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

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
              회식비 사용 내역
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              회사 공동 예산 — 전 직원이 함께 봅니다.
            </p>
          </div>
          <Link
            href="/common-budget"
            className="whitespace-nowrap text-xs text-brand-blue hover:underline"
          >
            ← 공동 예산
          </Link>
        </div>

        <section className="mt-6">
          <TeamDinnerExpensesList items={items} currentUserId={user.id} />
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
