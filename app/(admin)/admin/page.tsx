import { requireRole } from "@/lib/auth";
import { AppHeader } from "@/components/nav/AppHeader";
import { RolloverStatusCard } from "@/components/admin/RolloverStatusCard";

// 관리자 홈(placeholder). 접근 차단은 (admin)/layout.tsx 가 보장한다.
// 실제 관리 기능(직원 관리·정산 등)은 이후 에픽에서 추가.
export default async function AdminHomePage() {
  const user = await requireRole("ADMIN");

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <h2 className="text-2xl font-bold text-brand-navy sm:text-3xl">
          {user.name}님, 환영합니다 👋
        </h2>
        <p className="mt-3 text-gray-600">
          현재 <span className="font-semibold text-brand-blue">관리자</span>{" "}
          권한으로 로그인되어 있습니다.
        </p>
        <p className="mt-3 max-w-2xl break-keep text-balance text-sm text-gray-500">
          상단 메뉴에서 직원 관리·공동 예산·구매 취합·수정·삭제 요청·월말 정산을
          이용할 수 있습니다.
        </p>
        <div className="mt-8 w-full max-w-md text-center">
          <RolloverStatusCard />
        </div>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
