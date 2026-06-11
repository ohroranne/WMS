import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { AppHeader } from "@/components/nav/AppHeader";
import { CommonBudgetSummaryCard } from "@/components/common-budget/CommonBudgetSummaryCard";
import { getCommonBudgetSummary } from "@/lib/services/common-budget-service";

// Story 3.1 — 회식비·공용 복지비 공동 예산 공유 조회 페이지.
// 서버 컴포넌트 — 데이터 서버 조회·계산. 클라이언트 컴포넌트 없음(조회 전용).
// (shared) 그룹이므로 admin redirect 없이 직원·관리자 모두 같은 화면을 본다.
export default async function CommonBudgetPage() {
  const user = await requireUser();

  // 카드 2장(회식비·공용 복지비). 각 조회 내부에서 멱등 GRANT 첫 진입 보호.
  const teamDinner = await getCommonBudgetSummary("TEAM_DINNER");
  const commonWelfare = await getCommonBudgetSummary("COMMON_WELFARE");

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          회식비·공용 복지비 공동 예산
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          회사 공동 예산은 모든 직원이 함께 확인합니다. 개인에게 배분되지
          않습니다.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:gap-4">
          <CommonBudgetSummaryCard {...teamDinner} />
          {/* 회식비 등록·내역(3.2)·공용 복지비 등록·내역(3.3) 진입 */}
          <div className="-mt-1 flex gap-2">
            <Link
              href="/expenses/team-dinner/new"
              className="rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
            >
              회식비 사용 등록
            </Link>
            <Link
              href="/expenses/team-dinner"
              className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-brand-navy transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
            >
              사용 내역 보기
            </Link>
          </div>
          <CommonBudgetSummaryCard {...commonWelfare} />
          <div className="-mt-1 flex gap-2">
            <Link
              href="/expenses/common-welfare/new"
              className="rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
            >
              공용 복지비 사용 등록
            </Link>
            <Link
              href="/expenses/common-welfare"
              className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-brand-navy transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
            >
              사용 내역 보기
            </Link>
          </div>
        </div>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
