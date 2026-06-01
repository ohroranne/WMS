import Link from "next/link";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      {/* 상단 브랜드 헤더 */}
      <header className="bg-brand-navy px-5 py-4">
        <h1 className="text-lg font-bold text-white sm:text-xl">
          자율운영비 관리 시스템
          <span className="ml-1 text-sm font-normal text-brand-cyan">
            (가칭)
          </span>
        </h1>
      </header>

      {/* 본문 */}
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <h2 className="text-2xl font-bold text-brand-navy sm:text-3xl">
          환영합니다 👋
        </h2>
        <p className="mt-4 max-w-md leading-relaxed text-gray-600">
          데카사이트 자율운영비(복지비) 사용·정산을 한곳에서 관리하는
          시스템입니다. 로그인·간식비·회식비·온라인 구매·월말 정산 기능이 차례로
          추가됩니다.
        </p>

        <Link
          href="/login"
          className="mt-8 inline-flex items-center justify-center rounded-md bg-brand-navy px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan"
        >
          로그인
        </Link>

        <div className="mt-10 rounded-lg border border-gray-200 bg-gray-50 px-5 py-4 text-sm text-gray-500">
          현재 <span className="font-semibold text-brand-blue">기반 구축</span>
          단계입니다. 서버·데이터베이스 연결 상태는{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-brand-navy">
            /api/health
          </code>{" "}
          에서 확인할 수 있습니다.
        </div>
      </main>

      {/* 하단 */}
      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
