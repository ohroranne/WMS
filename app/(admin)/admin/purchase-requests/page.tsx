import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PurchaseAdminNav } from "@/components/nav/PurchaseAdminNav";
import {
  EmployeePurchaseRequestsView,
  type AdminPurchaseRow,
} from "@/components/admin/purchase-requests/EmployeePurchaseRequestsView";

export const dynamic = "force-dynamic";

// 관리자 직원별 구매 신청 현황 (URL /admin/purchase-requests, Epic5 UX — 읽기 전용).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + requireRole = 3중 방어.
//  - 직원을 골라 그 직원의 구매 신청 전체(상태 포함)를 한눈에 본다. 조치는 기존 화면으로 링크.
export default async function AdminPurchaseRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ employee?: string }>;
}) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;

  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  // 선택 직원은 명단 화이트리스트로 검증.
  const selectedEmployeeId = employees.some((e) => e.id === sp.employee)
    ? sp.employee
    : undefined;

  let requests: AdminPurchaseRow[] = [];
  if (selectedEmployeeId) {
    const rows = await prisma.purchaseRequest.findMany({
      where: { requesterId: selectedEmployeeId },
      orderBy: { createdAt: "desc" },
      take: 200, // 8명·월 규모라 충분.
      select: {
        id: true,
        itemName: true,
        itemUrl: true,
        quantity: true,
        estimatedAmount: true,
        status: true,
        createdAt: true,
      },
    });
    requests = rows.map((r) => ({
      id: r.id,
      itemName: r.itemName,
      itemUrl: r.itemUrl,
      quantity: r.quantity,
      estimatedAmount: r.estimatedAmount,
      status: r.status,
      createdAt: r.createdAt,
    }));
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />
      <PurchaseAdminNav />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">구매 신청 현황</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원을 골라 그 직원이 신청한 온라인 구매를 상태와 함께 확인합니다. 취소·반품 등
          조치는 각 건에서 해당 화면(구매 취합·구매 반품)으로 이동해 처리합니다.
        </p>

        <section className="mt-6">
          <EmployeePurchaseRequestsView
            employees={employees}
            selectedEmployeeId={selectedEmployeeId}
            requests={requests}
          />
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
