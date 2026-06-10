import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { TeamDinnerExpenseForm } from "@/components/expenses/TeamDinnerExpenseForm";
import { getCommonBudgetSummary } from "@/lib/services/common-budget-service";

// Story 3.2 — 회식비 사용 등록 (참석자 명단·영수증·예산 차감·초과 경고).
// (shared) 그룹이므로 admin redirect 없이 직원·관리자 모두 같은 화면을 본다.
export default async function TeamDinnerExpenseNewPage() {
  const user = await requireUser();

  // 현재 회식비 가용 예산(ensure 포함). 폼의 초과 경고 기준값으로 전달.
  const summary = await getCommonBudgetSummary("TEAM_DINNER");

  // 재직 직원 목록 — 참석자 체크박스용(타이핑 없이 선택).
  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          회식비 사용 등록
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          금액·일자·매장·회식 회차·참석자 명단·영수증 사진을 입력해 주세요.
          참석자는 재직 직원을 체크하고, 외부 동석자가 있으면 이름만 추가합니다.
        </p>
        <p className="mt-2 rounded-md bg-brand-cyan/10 px-3 py-2 text-sm text-brand-navy">
          현재 회식비 가용 예산{" "}
          <strong>{summary.balanceKrw.toLocaleString("ko-KR")}원</strong> —
          회사 공동 예산입니다. 초과해도 등록되며 대표 승인 별도 처리 대상이
          됩니다.
        </p>

        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <TeamDinnerExpenseForm
            employees={employees}
            availableBudgetKrw={summary.balanceKrw}
          />
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
