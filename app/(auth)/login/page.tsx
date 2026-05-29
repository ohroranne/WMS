import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { LoginForm } from "@/components/auth/LoginForm";

export default async function LoginPage() {
  // 이미 로그인한 사용자는 대시보드로 보낸다.
  const session = await auth();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="bg-brand-navy px-5 py-4">
        <h1 className="text-lg font-bold text-white sm:text-xl">
          자율운영비 관리 시스템
          <span className="ml-1 text-sm font-normal text-brand-cyan">(가칭)</span>
        </h1>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="mb-1 text-2xl font-bold text-brand-navy">로그인</h2>
          <p className="mb-6 text-sm text-gray-500">
            회사 이메일과 비밀번호로 로그인하세요.
          </p>
          <LoginForm />
        </div>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
