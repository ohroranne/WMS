import { requireUser } from "@/lib/auth";
import { AppHeader } from "@/components/nav/AppHeader";
import { CommonWelfareExpenseForm } from "@/components/expenses/CommonWelfareExpenseForm";
import { getCommonBudgetSummary } from "@/lib/services/common-budget-service";

// Story 3.3 — 공용 복지비 사용 등록 (품목·영수증·예산 차감·초과 경고).
// (shared) 그룹이므로 admin redirect 없이 직원·관리자 모두 같은 화면을 본다.
// 회식비와 달리 참석자가 없으므로 재직 직원 목록 조회가 없다.
export default async function CommonWelfareExpenseNewPage() {
  const user = await requireUser();

  // 현재 공용비 가용 예산(ensure 포함). 폼의 초과 경고 기준값으로 전달.
  const summary = await getCommonBudgetSummary("COMMON_WELFARE");

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          공용 복지비 사용 등록
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          금액·일자·매장·품목·영수증 사진을 입력해 주세요.
        </p>
        <p className="mt-2 rounded-md bg-brand-cyan/10 px-3 py-2 text-sm text-brand-navy">
          현재 공용 복지비 가용 예산{" "}
          <strong>{summary.balanceKrw.toLocaleString("ko-KR")}원</strong> —
          회사 공동 예산입니다. 초과해도 등록됩니다.
        </p>

        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <CommonWelfareExpenseForm availableBudgetKrw={summary.balanceKrw} />
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
