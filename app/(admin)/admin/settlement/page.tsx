import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { toYearMonthKst } from "@/lib/domain/expense";
import { getSettlementData } from "@/lib/services/settlement-service";
import { getMonthlyCloseStatus } from "@/lib/services/monthly-close-service";
import type { SettlementCategory } from "@/lib/domain/settlement";
import { MonthCloseControl } from "@/components/admin/settlement/MonthCloseControl";
import { SettlementFilters } from "@/components/admin/settlement/SettlementFilters";
import { CategorySummaryCards } from "@/components/admin/settlement/CategorySummaryCards";
import { EmployeeBreakdownTable } from "@/components/admin/settlement/EmployeeBreakdownTable";
import { MissingEvidenceList } from "@/components/admin/settlement/MissingEvidenceList";
import { DuplicateSuspectsList } from "@/components/admin/settlement/DuplicateSuspectsList";

export const dynamic = "force-dynamic";

// 입력 화이트리스트(권한·보안) — 잘못된 searchParams 는 기본값으로 폴백한다(읽기 전용이라 throw 대신 폴백).
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const CATEGORIES: SettlementCategory[] = [
  "PERSONAL_SNACK",
  "TEAM_DINNER",
  "COMMON_WELFARE",
];

function isCategory(v: string | undefined): v is SettlementCategory {
  return !!v && (CATEGORIES as string[]).includes(v);
}

// 관리자 월말 정산 대시보드 (URL /admin/settlement, Story 5.2).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + requireRole = 3중 방어.
//  - 읽기 전용: 집계·누락·중복을 보여주고 해당 내역으로 데려다준다(원장 변경 없음).
export default async function SettlementPage({
  searchParams,
}: {
  searchParams: Promise<{
    ym?: string;
    employee?: string;
    category?: string;
  }>;
}) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;

  // 필터 드롭다운용 ACTIVE 직원 전체 명단(필터와 무관하게 항상 전체).
  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  // 화이트리스트 검증 후 사용.
  const yearMonth =
    sp.ym && YM_RE.test(sp.ym) ? sp.ym : toYearMonthKst(new Date());
  const category = isCategory(sp.category) ? sp.category : undefined;
  const employeeId =
    sp.employee && employees.some((e) => e.id === sp.employee)
      ? sp.employee
      : undefined;

  const data = await getSettlementData({ yearMonth, employeeId, category });

  // 마감 상태(AC4·AC6) + 마감 전 경고용 미처리(PENDING) 수정·삭제 요청 수(AC5).
  // 경고 건수는 필터와 무관한 그 달 전체 기준이라야 하므로 closeStatus·pendingCount 는
  // employeeId·category 필터를 적용하지 않은 yearMonth 기준으로 별도 조회한다.
  const [closeStatus, pendingRequestCount] = await Promise.all([
    getMonthlyCloseStatus(yearMonth),
    prisma.editRequest.count({
      where: { status: "PENDING", expense: { yearMonth } },
    }),
  ]);
  const isClosed = closeStatus?.status === "CLOSED";
  const closedAtText = closeStatus?.closedAt
    ? new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(closeStatus.closedAt)
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">월말 정산</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원별·카테고리별 사용 집계와 증빙 누락·중복 의심 건을 한 화면에서
          확인합니다. 영수증과 비교해 점검하고, 문제가 있으면 해당 내역으로
          이동해 조치하세요.
        </p>

        {/* 안전 상한 도달 경고 — 일부 내역이 잘려 집계가 과소일 수 있음(현 규모 도달 불가). */}
        {data.truncated && (
          <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            이 달의 내역이 매우 많아 일부만 집계했습니다. 표시된 합계가 실제보다
            적을 수 있으니, 기간을 좁혀 다시 조회하세요.
          </p>
        )}

        {/* 월 마감 컨트롤 (Story 5.3 — AC1·AC5·AC6) */}
        <section className="mt-6">
          <MonthCloseControl
            yearMonth={yearMonth}
            isClosed={isClosed}
            closedByName={closeStatus?.closedByName ?? null}
            closedAt={closedAtText}
            missingEvidenceCount={data.missingEvidence.length}
            unreceivedCount={data.unreceivedPurchases.length}
            duplicateCount={data.duplicateGroups.length}
            pendingRequestCount={pendingRequestCount}
          />
        </section>

        {/* 필터 바 (AC4) */}
        <section className="mt-6">
          <SettlementFilters
            yearMonth={yearMonth}
            employeeId={employeeId}
            category={category}
            employees={employees}
          />
        </section>

        {/* ① 카테고리별 집계 (AC1) */}
        <section className="mt-8">
          <h3 className="text-lg font-semibold text-brand-navy">
            카테고리별 집계
          </h3>
          <div className="mt-3">
            <CategorySummaryCards aggregate={data.categoryAggregate} />
          </div>
        </section>

        {/* ② 직원별 개인 간식비 (AC1) */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            직원별 개인 간식비 사용액
          </h3>
          <div className="mt-3">
            {category && category !== "PERSONAL_SNACK" ? (
              // 이 표는 개인 간식비 전용 — 다른 카테고리 필터에선 전원 0원으로 오해 소지가 있어
              // 표 대신 안내를 띄운다(카테고리=전체 또는 개인 간식비에서 확인).
              <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
                직원별 개인 간식비 표는 카테고리 필터가 “전체” 또는 “개인 간식비”일
                때만 표시됩니다.
              </p>
            ) : (
              <EmployeeBreakdownTable rows={data.employeeUsage} />
            )}
          </div>
        </section>

        {/* ③ 누락 건 (AC2/AC5) */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">증빙 누락</h3>
          <p className="mt-1 text-xs text-gray-500">
            영수증·참석자 명단이 빠졌거나, 결제했지만 수령이 확인되지 않은
            온라인 구매를 표시합니다.
          </p>
          <div className="mt-3">
            <MissingEvidenceList
              items={data.missingEvidence}
              purchases={data.unreceivedPurchases}
            />
          </div>
        </section>

        {/* ④ 중복 의심 (AC3/AC5) */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">중복 의심</h3>
          <p className="mt-1 text-xs text-gray-500">
            같은 결제자·금액·일자·매장으로 2건 이상 등록된 건입니다. 경고만
            표시하며 자동으로 삭제하지 않습니다 — 확인 후 필요하면 조치하세요.
          </p>
          <div className="mt-3">
            <DuplicateSuspectsList groups={data.duplicateGroups} />
          </div>
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
