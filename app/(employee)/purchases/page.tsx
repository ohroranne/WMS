import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PersonalBalanceCard } from "@/components/expenses/PersonalBalanceCard";
import { PurchaseRequestForm } from "@/components/purchases/PurchaseRequestForm";
import {
  MyPurchaseRequestsList,
  type PurchaseRequestRow,
} from "@/components/purchases/MyPurchaseRequestsList";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

// Story 4.1 — 온라인 구매 신청 페이지(서버 컴포넌트).
// (employee) 레이아웃이 requireUser + 관리자 /admin 리다이렉트를 이미 수행하므로
// 여기서 재차 가드하지 않는다. user.id 는 잔액·목록 조회에 사용.
export default async function PurchasesPage() {
  const user = await requireUser();

  const yearMonth = toYearMonthKst(new Date());

  // 본인 잔액 — 대시보드와 동일 패턴(findMany → computePersonalBalance).
  const ledgerEntries = await prisma.personalLedger.findMany({
    where: { userId: user.id, yearMonth },
    select: { type: true, amount: true },
  });
  const balance = computePersonalBalance(ledgerEntries);

  const requests = await prisma.purchaseRequest.findMany({
    where: { requesterId: user.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      itemUrl: true,
      quantity: true,
      estimatedAmount: true,
      reservedAmount: true,
      status: true,
      createdAt: true,
      batchId: true,
    },
  });

  // Story 4.2: 결제완료 신청의 실제 결제액(SPEND 절댓값) — 목록에 "결제 N원" 표시용.
  // 신청 화면에서 본인이 실제 차감액을 바로 확인할 수 있게 한다.
  const spendRows = requests.length
    ? await prisma.personalLedger.findMany({
        where: {
          userId: user.id,
          type: "SPEND",
          relatedRequestId: { in: requests.map((r) => r.id) },
        },
        select: { relatedRequestId: true, amount: true },
      })
    : [];
  const paidByRequest = new Map<string, number>();
  for (const row of spendRows) {
    if (row.relatedRequestId) {
      paidByRequest.set(row.relatedRequestId, Math.abs(row.amount));
    }
  }

  // Story 4.2: 결제완료 신청의 배치 영수증 — 본인이 실제 결제 증빙을 직접 확인할 수 있게
  // 목록에 "영수증 보기" 링크를 단다(/api/files 는 로그인 직원 조회 허용).
  const batchIds = [
    ...new Set(
      requests
        .filter((r) => r.status === "PURCHASED" && r.batchId)
        .map((r) => r.batchId as string),
    ),
  ];
  const batchAttachments = batchIds.length
    ? await prisma.attachment.findMany({
        where: { batchId: { in: batchIds } },
        select: { id: true, batchId: true, originalName: true },
      })
    : [];
  const receiptsByBatch = new Map<string, { id: string; originalName: string }[]>();
  for (const a of batchAttachments) {
    if (!a.batchId) continue;
    const arr = receiptsByBatch.get(a.batchId) ?? [];
    arr.push({ id: a.id, originalName: a.originalName });
    receiptsByBatch.set(a.batchId, arr);
  }

  const items: PurchaseRequestRow[] = requests.map((r) => ({
    ...r,
    paidAmount: paidByRequest.get(r.id) ?? null,
    receipts: r.batchId ? receiptsByBatch.get(r.batchId) ?? [] : [],
  }));

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          온라인 구매 신청
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          개인 간식비로 온라인 구매를 신청하면 경영지원이 대행 결제합니다. 신청
          금액은 잔액에서 예약(보류)되며, 취소하면 즉시 복원됩니다.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:gap-4">
          <PersonalBalanceCard
            balanceKrw={balance.balanceKrw}
            grantedKrw={balance.grantedKrw}
            spentKrw={balance.spentKrw}
            reservedKrw={balance.reservedKrw}
            yearMonth={yearMonth}
            usedFallback={balance.usedFallback}
          />
        </div>

        <section className="mt-8">
          <h3 className="text-base font-semibold text-brand-navy">새 구매 신청</h3>
          <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <PurchaseRequestForm availableBalanceKrw={balance.balanceKrw} />
          </div>
        </section>

        <section className="mt-8">
          <h3 className="text-base font-semibold text-brand-navy">내 신청 목록</h3>
          <p className="mt-1 text-xs text-gray-500">
            최근 신청 200건까지 표시됩니다. “신청됨” 상태에서만 취소할 수 있습니다.
          </p>
          <div className="mt-3">
            <MyPurchaseRequestsList items={items} />
          </div>
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
