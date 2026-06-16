import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PurchaseAdminNav } from "@/components/nav/PurchaseAdminNav";
import { PURCHASE_STATUS_LABEL } from "@/lib/domain/purchase-request";
import {
  PendingReturnsList,
  type PendingReturnItem,
} from "@/components/admin/purchase-returns/PendingReturnsList";
import {
  AdminReturnForm,
  type ReturnCandidate,
} from "@/components/admin/purchase-returns/AdminReturnForm";

export const dynamic = "force-dynamic";

// 관리자 구매 반품 화면 (URL /admin/purchase-returns, Story 4.4).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + requireRole = 3중 방어.
//  - 섹션 A: 신청자 반품 요청 대기(경로 A) → 확정/반려.
//  - 섹션 B: 관리자 단독 반품(경로 B) → 결제완료·수령확인 후보를 직접 골라 처리.
export default async function PurchaseReturnsPage({
  searchParams,
}: {
  searchParams: Promise<{ requestId?: string }>;
}) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;
  const targetRequestId = sp.requestId?.trim() || undefined;

  // 1) 반품 요청 대기(RETURN_REQUESTED) — 경로 A.
  const pending = await prisma.purchaseRequest.findMany({
    where: { status: "RETURN_REQUESTED" },
    orderBy: { returnRequestedAt: "asc" },
    select: {
      id: true,
      itemUrl: true,
      returnReason: true,
      returnRequestedAt: true,
      requester: { select: { name: true } },
    },
  });

  // 2) 단독 반품 후보(PURCHASED·RECEIVED) — 경로 B.
  const candidates = await prisma.purchaseRequest.findMany({
    where: { status: { in: ["PURCHASED", "RECEIVED"] } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      itemName: true,
      quantity: true,
      status: true,
      requester: { select: { name: true } },
    },
  });

  // 3) 결제액(원 SPEND 절댓값) — 대기·후보 신청 공통. relatedRequestId 로 묶음 조회.
  const allIds = [...pending.map((r) => r.id), ...candidates.map((r) => r.id)];
  const spendRows = allIds.length
    ? await prisma.personalLedger.findMany({
        where: { type: "SPEND", relatedRequestId: { in: allIds } },
        select: { relatedRequestId: true, amount: true },
      })
    : [];
  const paidByRequest = new Map<string, number>();
  for (const row of spendRows) {
    if (row.relatedRequestId) {
      paidByRequest.set(row.relatedRequestId, Math.abs(row.amount));
    }
  }

  // 4) 대기 신청의 반품 증빙 사진(RETURN) — 썸네일.
  const returnAtt = pending.length
    ? await prisma.attachment.findMany({
        where: { requestId: { in: pending.map((r) => r.id) }, type: "RETURN" },
        select: { id: true, requestId: true },
      })
    : [];
  const photosByRequest = new Map<string, { id: string }[]>();
  for (const a of returnAtt) {
    if (!a.requestId) continue;
    const arr = photosByRequest.get(a.requestId) ?? [];
    arr.push({ id: a.id });
    photosByRequest.set(a.requestId, arr);
  }

  const pendingItems: PendingReturnItem[] = pending.map((r) => ({
    id: r.id,
    requesterName: r.requester.name,
    itemUrl: r.itemUrl,
    paidAmount: paidByRequest.get(r.id) ?? null,
    reason: r.returnReason,
    requestedAt: r.returnRequestedAt,
    photos: photosByRequest.get(r.id) ?? [],
  }));

  const candidateItems: ReturnCandidate[] = candidates.map((r) => ({
    id: r.id,
    requesterName: r.requester.name,
    itemName: r.itemName,
    quantity: r.quantity,
    paidAmount: paidByRequest.get(r.id) ?? null,
    statusLabel: PURCHASE_STATUS_LABEL[r.status],
  }));

  // 딥링크(?requestId=) — 구매 현황 등에서 특정 신청의 "반품 처리"로 들어온 경우 그 신청을
  // 해당 섹션에서 자동 선택/강조한다(대기=강조, 후보=폼 자동 선택).
  const highlightPendingId =
    targetRequestId && pendingItems.some((i) => i.id === targetRequestId)
      ? targetRequestId
      : undefined;
  const preselectCandidateId =
    targetRequestId && candidateItems.some((i) => i.id === targetRequestId)
      ? targetRequestId
      : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />
      <PurchaseAdminNav />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">구매 반품</h2>
        <p className="mt-1 text-sm text-gray-500">
          미수령·반품 건을 확정하면 신청자의 가용 잔액이 복원됩니다. 반품 확정은
          되돌리기 어려우니 확인 후 진행해 주세요.
        </p>

        {/* 섹션 A: 반품 요청 대기 */}
        <section className="mt-8">
          <h3 className="text-lg font-semibold text-brand-navy">
            반품 요청 대기 ({pendingItems.length}건)
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            직원이 올린 반품 요청입니다. 확정하면 잔액이 복원되고, 반려하면 원
            상태(결제완료/수령확인)로 돌아갑니다.
          </p>
          <PendingReturnsList items={pendingItems} highlightId={highlightPendingId} />
        </section>

        {/* 섹션 B: 관리자 단독 반품 */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            관리자 단독 반품
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            신청자 요청 없이도 결제완료·수령확인 건을 직접 반품 처리할 수 있습니다.
          </p>
          {candidateItems.length === 0 ? (
            <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              반품 처리할 수 있는 결제완료·수령확인 신청이 없습니다.
            </p>
          ) : (
            <AdminReturnForm
              candidates={candidateItems}
              initialSelectedId={preselectCandidateId}
            />
          )}
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
