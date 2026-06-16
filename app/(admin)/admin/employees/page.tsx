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

  // 1.5: 입사일·재직 상태 컬럼 포함. 정렬은 1.4와 동일(관리자 먼저 → 이름순).
  // _count: 삭제 시 함께 사라질 데이터가 있는지(경고 강도 결정용). 입사 자동지급
  // (INITIAL_PRORATE) 1건만 있는 신규 계정은 "실 활동 없음"으로 본다(personalLedger>1 기준).
  const employees = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      hireDate: true,
      status: true,
      _count: {
        select: {
          expenses: true,
          personalLedger: true,
          purchaseRequests: true,
          attendedDinners: true,
          editRequestsMade: true,
        },
      },
    },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });

  // 재직 인원수 — 이후 예산 산정(Epic 3)·매월 자동 처리(Epic 2) 의 기준(AC3).
  const activeCount = employees.filter((e) => e.status === "ACTIVE").length;
  const inactiveCount = employees.length - activeCount;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">직원 관리</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원 계정을 등록하고, 비밀번호 분실 시 임시 비밀번호를 재발급할 수
          있습니다.
        </p>

        {/* 재직 인원수 요약(AC3) — 본문은 큰 글씨로, 의미는 작은 회색 설명으로 분리 */}
        <section className="mt-6 rounded-lg border border-gray-200 bg-white px-4 py-3">
          <p className="text-lg font-semibold text-brand-navy">
            재직 {activeCount}명 · 퇴사 {inactiveCount}명
          </p>
          <p className="mt-1 text-xs text-gray-500">
            재직 인원수가 이후 예산 산정과 매월 자동 처리의 기준이 됩니다.
          </p>
        </section>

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
                  hireDate={emp.hireDate}
                  status={emp.status}
                  currentUserId={user.id}
                  hasRecords={
                    emp._count.expenses > 0 ||
                    emp._count.purchaseRequests > 0 ||
                    emp._count.attendedDinners > 0 ||
                    emp._count.editRequestsMade > 0 ||
                    emp._count.personalLedger > 1
                  }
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
