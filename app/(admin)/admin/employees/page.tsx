import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { EmployeeForm } from "@/components/admin/EmployeeForm";
import { EmployeeListRow } from "@/components/admin/EmployeeListRow";

// 관리자 직원 관리 화면 (URL /admin/employees).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + 액션 첫 줄 requireRole = 3중 방어
//  - 1.4 범위: 등록 + 최소 목록(재발급 버튼). 수정·상태 관리는 1.5에서 같은 화면을 증분 확장.
export default async function EmployeesPage() {
  const user = await requireRole("ADMIN");

  // 최소 목록 — 1.5에서 컬럼/필터 확장 예정.
  const employees = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">직원 관리</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원 계정을 등록하고, 비밀번호 분실 시 임시 비밀번호를 재발급할 수
          있습니다.
        </p>

        <section className="mt-8">
          <h3 className="text-lg font-semibold text-brand-navy">신규 직원 등록</h3>
          <p className="mt-1 text-xs text-gray-500">
            등록하면 시스템이 임시 비밀번호를 자동으로 만들어 1회만 보여드립니다.
          </p>
          <div className="mt-4">
            <EmployeeForm />
          </div>
        </section>

        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            등록된 직원 ({employees.length}명)
          </h3>
          {employees.length === 0 ? (
            <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              아직 등록된 직원이 없습니다. 위 폼에서 등록하세요.
            </p>
          ) : (
            <ul className="mt-3 rounded-lg border border-gray-200 px-4">
              {employees.map((emp) => (
                <EmployeeListRow
                  key={emp.id}
                  id={emp.id}
                  name={emp.name}
                  email={emp.email}
                  role={emp.role}
                />
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
