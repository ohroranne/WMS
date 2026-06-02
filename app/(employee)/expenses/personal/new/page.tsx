import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PersonalExpenseForm } from "@/components/expenses/PersonalExpenseForm";
import { PersonalBalanceCard } from "@/components/expenses/PersonalBalanceCard";
import { RecentPersonalExpenses } from "@/components/expenses/RecentPersonalExpenses";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

// 개인 간식비 사용 내역 등록 (Story 2.1 + Story 2.2).
// 페이지 상단 잔액 카드 → 등록 폼 → 본인 최근 등록 5건 미니 목록.
export default async function PersonalExpenseNewPage() {
  const user = await requireUser();

  // 잔액 — 진입 시점의 yearMonth(KST) 기준. 도메인 함수 1회 호출로 계산(Story 2.2 Task 2 패턴).
  const yearMonth = toYearMonthKst(new Date());
  const ledgerEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const balance = computePersonalBalance(ledgerEntries);

  const recent = await prisma.expense.findMany({
    where: {
      payerId: user.id,
      category: "PERSONAL_SNACK",
      status: "ACTIVE",
    },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      id: true,
      amount: true,
      paidAt: true,
      merchant: true,
      attachments: {
        select: { id: true, mimeType: true },
        take: 1,
      },
    },
  });

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8 sm:py-10">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          개인 간식비 사용 등록
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          결제 금액·일자·매장·영수증 사진을 입력해 주세요.
          매장칸에는 매장명과 품목을 함께 적어 주세요 (예: GS25 강남점 / 삼각김밥 외).
        </p>

        <div className="mt-6">
          <PersonalBalanceCard
            balanceKrw={balance.balanceKrw}
            grantedKrw={balance.grantedKrw}
            spentKrw={balance.spentKrw}
            yearMonth={yearMonth}
            usedFallback={balance.usedFallback}
          />
        </div>

        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <PersonalExpenseForm balanceKrw={balance.balanceKrw} />
        </section>

        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-brand-navy">
              내 최근 등록 내역
            </h3>
            <Link
              href="/expenses/personal"
              className="text-xs text-brand-blue hover:underline"
            >
              전체 보기
            </Link>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            최근 5건만 보입니다. 전체 목록은 “사용 내역” 메뉴에서 확인할 수 있습니다.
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
