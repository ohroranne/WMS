import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { AppHeader } from "@/components/nav/AppHeader";

// 사원 대시보드(로그인 후 기본 진입점).
// 관리자가 들어오면 관리자 홈으로 보낸다(AC3 — 역할별 첫 화면).
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.role === "ADMIN") {
    redirect("/admin");
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <h2 className="text-2xl font-bold text-brand-navy sm:text-3xl">
          {user.name}님, 환영합니다 👋
        </h2>
        <p className="mt-3 text-gray-600">
          현재 <span className="font-semibold text-brand-blue">직원</span> 권한으로
          로그인되어 있습니다.
        </p>
        <p className="mt-6 max-w-md text-sm text-gray-500">
          잔액·간식비·회식비 등 내 사용 화면은 다음 단계에서 차례로 추가됩니다.
        </p>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
