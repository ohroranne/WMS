import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PersonalBalanceCard } from "@/components/expenses/PersonalBalanceCard";
import { PurchaseRequestForm } from "@/components/purchases/PurchaseRequestForm";
import { ReceiptConfirmForm } from "@/components/purchases/ReceiptConfirmForm";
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
      itemName: true,
      itemUrl: true,
      quantity: true,
      estimatedAmount: true,
      reservedAmount: true,
      status: true,
      createdAt: true,
      batchId: true,
      receivedAt: true,
      returnReason: true,
      returnRequestedAt: true,
      returnedAt: true,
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

  // Story 4.2: 결제완료·수령확인 신청의 배치 영수증 — 본인이 실제 결제 증빙을 직접 확인할 수
  // 있게 목록에 "영수증 보기" 링크를 단다(/api/files 는 로그인 직원 조회 허용).
  // Story 4.3: RECEIVED 행도 batchId 가 유지되므로 영수증 링크를 계속 노출(상태 조건에 RECEIVED 포함).
  const batchIds = [
    ...new Set(
      requests
        .filter(
          (r) =>
            (r.status === "PURCHASED" || r.status === "RECEIVED") && r.batchId,
        )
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

  // Story 4.3: 수령확인(RECEIVED) 신청의 물품 실물 사진(PRODUCT) — 목록에 "물품 사진 보기" 링크.
  const receivedIds = requests
    .filter((r) => r.status === "RECEIVED")
    .map((r) => r.id);
  const productAttachments = receivedIds.length
    ? await prisma.attachment.findMany({
        where: { requestId: { in: receivedIds }, type: "PRODUCT" },
        select: { id: true, requestId: true },
      })
    : [];
  const photosByRequest = new Map<string, { id: string }[]>();
  for (const a of productAttachments) {
    if (!a.requestId) continue;
    const arr = photosByRequest.get(a.requestId) ?? [];
    arr.push({ id: a.id });
    photosByRequest.set(a.requestId, arr);
  }

  // Story 4.4: 반품 요청/확정 신청의 반품 증빙 사진(RETURN) — 목록 썸네일용.
  const returnIds = requests
    .filter(
      (r) => r.status === "RETURN_REQUESTED" || r.status === "RETURNED",
    )
    .map((r) => r.id);
  const returnAttachments = returnIds.length
    ? await prisma.attachment.findMany({
        where: { requestId: { in: returnIds }, type: "RETURN" },
        select: { id: true, requestId: true },
      })
    : [];
  const returnPhotosByRequest = new Map<string, { id: string }[]>();
  for (const a of returnAttachments) {
    if (!a.requestId) continue;
    const arr = returnPhotosByRequest.get(a.requestId) ?? [];
    arr.push({ id: a.id });
    returnPhotosByRequest.set(a.requestId, arr);
  }

  // Story 4.4: 반품 확정(RETURNED) 신청의 복원/소멸 금액 — REFUND 합·EXPIRE 절댓값 합.
  // 순 복원액 = refundKrw − expiredKrw 를 목록에 표시(사용자 혼동 방지).
  const returnedIds = requests
    .filter((r) => r.status === "RETURNED")
    .map((r) => r.id);
  const refundExpireRows = returnedIds.length
    ? await prisma.personalLedger.findMany({
        where: {
          userId: user.id,
          type: { in: ["REFUND", "EXPIRE"] },
          relatedRequestId: { in: returnedIds },
        },
        select: { relatedRequestId: true, type: true, amount: true },
      })
    : [];
  const refundByRequest = new Map<string, number>();
  const expiredByRequest = new Map<string, number>();
  for (const row of refundExpireRows) {
    if (!row.relatedRequestId) continue;
    if (row.type === "REFUND") {
      refundByRequest.set(
        row.relatedRequestId,
        (refundByRequest.get(row.relatedRequestId) ?? 0) + row.amount,
      );
    } else if (row.type === "EXPIRE") {
      expiredByRequest.set(
        row.relatedRequestId,
        (expiredByRequest.get(row.relatedRequestId) ?? 0) + Math.abs(row.amount),
      );
    }
  }

  const items: PurchaseRequestRow[] = requests.map((r) => ({
    ...r,
    paidAmount: paidByRequest.get(r.id) ?? null,
    receipts: r.batchId ? receiptsByBatch.get(r.batchId) ?? [] : [],
    productPhotos: photosByRequest.get(r.id) ?? [],
    returnPhotos: returnPhotosByRequest.get(r.id) ?? [],
    refundKrw: refundByRequest.get(r.id) ?? null,
    expiredKrw: expiredByRequest.get(r.id) ?? null,
  }));

  // Story 4.3: 결제완료(PURCHASED) 신청은 수령 확인 후보. 묶음 폼 1개로 목록 위에 렌더.
  const purchasedCandidates = requests
    .filter((r) => r.status === "PURCHASED")
    .map((r) => ({
      id: r.id,
      itemUrl: r.itemUrl,
      estimatedAmount: r.estimatedAmount,
    }));

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 sm:max-w-2xl sm:px-5 sm:py-8">
        <h2 className="text-xl font-bold text-brand-navy sm:text-2xl">
          온라인 구매 신청
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          개인 간식비로 온라인 구매를 신청하면 경영지원이 대행 결제합니다.
          <br />
          신청 금액은 잔액에서 예약(보류)되며, 취소하면 즉시 복원됩니다.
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
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <p className="font-semibold">[냉장·냉동 식품 안내]</p>
            <p className="mt-1">
              냉장·냉동 식품은 신청자 본인 책임으로 수령·보관 부탁드립니다.
              <br />
              부득이한 경우 동료에게 부탁하여 처리해 주시기 바랍니다.
            </p>
            <p className="mt-1">
              ※ 냉장·냉동 식품은 보관 상태에 따라 안전 문제가 발생할 수 있어 각별한
              주의가 필요합니다.
              <br />
              관련 문제가 반복적으로 발생할 경우, 향후 운영지침이 변경될 수 있습니다.
            </p>
          </div>
          <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <PurchaseRequestForm availableBalanceKrw={balance.balanceKrw} />
          </div>
        </section>

        {purchasedCandidates.length > 0 ? (
          <section className="mt-8">
            <h3 className="text-base font-semibold text-brand-navy">수령 확인</h3>
            <p className="mt-1 text-xs text-gray-500">
              결제 완료된 구매 물품을 받으면 물품 실물 사진을 첨부해 수령을
              확인해 주세요.
              <br />
              같이 배송된 여러 건은 함께 선택해 한 번에 수령 확인할 수 있습니다.
            </p>
            <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
              <ReceiptConfirmForm candidates={purchasedCandidates} />
            </div>
          </section>
        ) : null}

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
