import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { RefundForm } from "@/components/expenses/RefundForm";

// 환불 등록 페이지 (Story 2.6).
// 서버 컴포넌트 — 첫 줄에서 requireUser + 4종 가드(존재·본인·PERSONAL_SNACK·ACTIVE).
// 가드 통과 못 하면 즉시 /expenses/personal 로 redirect (architecture/coding-standards.md "권한은 진입부에서").

function formatKstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export default async function PersonalRefundRegisterPage({
  params,
}: {
  params: Promise<{ expenseId: string }>;
}) {
  const user = await requireUser();
  const { expenseId } = await params;

  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: {
      id: true,
      payerId: true,
      category: true,
      status: true,
      amount: true,
      paidAt: true,
      merchant: true,
    },
  });

  // 4종 가드 — 어느 하나라도 실패하면 목록으로 복귀(403 노출 회피).
  if (
    !expense ||
    expense.payerId !== user.id ||
    expense.category !== "PERSONAL_SNACK" ||
    expense.status !== "ACTIVE"
  ) {
    redirect("/expenses/personal");
  }

  const originalPaidAt = formatKstYmd(expense.paidAt);

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-5 py-8 sm:max-w-2xl sm:py-10">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          환불 등록
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          결제가 취소되었거나 환불받은 금액을 등록하면 잔액이 복원됩니다.
        </p>

        <section className="mt-6 rounded-md border border-gray-200 bg-gray-50 p-4 text-sm text-gray-800">
          <dl className="flex flex-col gap-1.5">
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500">매장·품목</dt>
              <dd className="font-medium text-brand-navy">
                {expense.merchant}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500">결제 일자</dt>
              <dd>{originalPaidAt}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500">원 결제 금액</dt>
              <dd className="font-semibold">{formatKrw(expense.amount)}</dd>
            </div>
          </dl>
        </section>

        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <RefundForm
            expenseId={expense.id}
            originalAmount={expense.amount}
            originalPaidAt={originalPaidAt}
            merchant={expense.merchant}
          />
        </section>

        <div className="mt-6 text-center">
          <Link
            href="/expenses/personal"
            className="text-xs text-gray-500 hover:underline"
          >
            ← 내 사용 내역으로 돌아가기
          </Link>
        </div>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
