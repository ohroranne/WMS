import { requireUser } from "@/lib/auth";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";

// 최초 로그인 시 비밀번호 강제 변경 화면.
//  - 강제 흐름: lib/auth.config.ts 의 authorized 콜백이 mustChangePassword=true 인 사용자를
//    이 경로로 보낸다. 이 페이지 자체는 변경 후에도 일반 비밀번호 변경 용도로 재사용 가능.
//  - 보호: middleware.ts matcher 에 /change-password 추가(아래 별도 작업).
export default async function ChangePasswordPage() {
  const user = await requireUser();
  const mustChange = user.mustChangePassword === true;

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
          <h2 className="mb-1 text-2xl font-bold text-brand-navy">
            {mustChange ? "비밀번호 변경" : "비밀번호 변경"}
          </h2>
          <p className="mb-6 text-sm text-gray-500">
            {mustChange
              ? "처음 로그인하셨습니다. 안전한 사용을 위해 비밀번호를 변경해주세요."
              : "새 비밀번호로 변경합니다."}
          </p>
          <ChangePasswordForm />
        </div>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
