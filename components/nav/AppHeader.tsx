import Link from "next/link";
import type { Role } from "@prisma/client";
import { logout } from "@/components/nav/actions";

// 역할별 공통 헤더 + 메뉴 + 로그아웃.
// 관리자/사원에게 서로 다른 메뉴를 보여준다(AC3). 메뉴 숨김은 편의일 뿐,
// 실제 접근 차단은 서버 가드(레이아웃·requireRole)가 담당한다.
export function AppHeader({ name, role }: { name: string; role: Role }) {
  const isAdmin = role === "ADMIN";
  const roleLabel = isAdmin ? "관리자" : "직원";

  return (
    <header className="bg-brand-navy text-white">
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h1 className="min-w-0 truncate text-lg font-bold sm:text-xl">
          자율운영비 관리 시스템
          <span className="ml-1 text-sm font-normal text-brand-cyan">(가칭)</span>
        </h1>
        <div className="flex shrink-0 items-center gap-3">
          <span className="whitespace-nowrap text-sm text-brand-cyan">
            {name}님 · {roleLabel}
          </span>
          <form action={logout}>
            <button
              type="submit"
              className="rounded-md border border-white/40 px-3 py-1.5 text-sm transition-colors hover:bg-white/10"
            >
              로그아웃
            </button>
          </form>
        </div>
      </div>

      <nav className="flex flex-wrap gap-1 border-t border-white/10 px-3 py-2 text-sm">
        {isAdmin ? (
          <>
            <Link
              href="/admin"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              관리자 홈
            </Link>
            <Link
              href="/admin/employees"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              직원 관리
            </Link>
            <Link
              href="/common-budget"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              공동 예산
            </Link>
            <Link
              href="/admin/purchase-batches"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              구매 취합
            </Link>
            <Link
              href="/admin/purchase-returns"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              구매 반품
            </Link>
            <Link
              href="/admin/purchase-requests"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              구매 현황
            </Link>
            <Link
              href="/admin/edit-requests"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              수정·삭제 요청
            </Link>
            <Link
              href="/admin/settlement"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              월말 정산
            </Link>
          </>
        ) : (
          <>
            <Link
              href="/dashboard"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              내 대시보드
            </Link>
            <Link
              href="/expenses/personal"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              사용 내역
            </Link>
            <Link
              href="/expenses/personal/new"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              등록하기
            </Link>
            <Link
              href="/purchases"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              구매 신청
            </Link>
            <Link
              href="/common-budget"
              className="whitespace-nowrap rounded px-3 py-1.5 hover:bg-white/10"
            >
              공동 예산
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
