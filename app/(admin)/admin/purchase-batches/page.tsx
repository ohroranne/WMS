import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { PurchaseAdminNav } from "@/components/nav/PurchaseAdminNav";
import {
  nextCutoff,
  groupRequestsByRequester,
  WEEKDAY_LABEL,
  type PurchaseBatchStatusLiteral,
} from "@/lib/domain/purchase-batch";
import { ScheduleConfigForm } from "@/components/admin/purchase-batches/ScheduleConfigForm";
import { BatchPaymentForm } from "@/components/admin/purchase-batches/BatchPaymentForm";
import { CarryOverButton } from "@/components/admin/purchase-batches/CarryOverButton";
import {
  PurchaseBatchHistory,
  type BatchHistoryItem,
} from "@/components/admin/purchase-batches/PurchaseBatchHistory";

export const dynamic = "force-dynamic";

// 관리자 정기 취합 & 일괄 결제 화면 (URL /admin/purchase-batches, Story 4.2).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + requireRole = 3중 방어
//  - D2 수동 마감: 페이지 진입 시 REQUESTED 신청을 신청자별로 묶어 보여주는 것이 곧 "취합".
export default async function PurchaseBatchesPage() {
  const user = await requireRole("ADMIN");

  // 1) 일정 설정(단일 행, 없으면 기본값) → 다음 마감 시각 산정.
  const config = await prisma.scheduleConfig.findUnique({
    where: { id: "singleton" },
    select: { weekday: true, cutoffTime: true },
  });
  const weekday = config?.weekday ?? 1;
  const cutoffTime = config?.cutoffTime ?? "11:00";
  const cutoff = nextCutoff({ now: new Date(), weekday, cutoffTime });
  const cutoffYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(cutoff);
  const cutoffHHMM = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(cutoff);
  const nextCutoffLabel = `${cutoffYmd}(${WEEKDAY_LABEL[weekday]}) ${cutoffHHMM}`;

  // 2) 취합 대기(REQUESTED) 신청 → 신청자별 그룹.
  const pending = await prisma.purchaseRequest.findMany({
    where: { status: "REQUESTED" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      requesterId: true,
      itemUrl: true,
      quantity: true,
      estimatedAmount: true,
      requester: { select: { name: true } },
    },
  });
  const groups = groupRequestsByRequester(pending);
  const pendingTotal = groups.reduce((s, g) => s + g.subtotalEstimated, 0);

  // 3) 과거 배치 이력 + 배치 영수증(soft pointer 라 별도 조회 후 묶음).
  //    조회 범위는 건수 상한이 아니라 보관 연한 기준 — 영수증·물품 사진 5년 보관 의무
  //    (국세기본법, NFR4)에 맞춰 최근 5년 내 처리 이력을 모두 보여준다(월별 그룹).
  //    take 는 폭주 방지용 안전 상한(8명·주간 취합 5년 ≈ 260건이라 실제로는 닿지 않음).
  const HISTORY_RETENTION_YEARS = 5;
  const historyCutoff = new Date();
  historyCutoff.setFullYear(
    historyCutoff.getFullYear() - HISTORY_RETENTION_YEARS,
  );
  const batches = await prisma.purchaseBatch.findMany({
    where: { closedAt: { gte: historyCutoff } },
    orderBy: { closedAt: "desc" },
    take: 2000,
    select: {
      id: true,
      closedAt: true,
      status: true,
      totalAmount: true,
      note: true,
    },
  });
  const attachments = await prisma.attachment.findMany({
    where: { batchId: { in: batches.map((b) => b.id) } },
    select: { id: true, batchId: true, originalName: true },
  });
  const receiptsByBatch = new Map<
    string,
    { id: string; originalName: string }[]
  >();
  for (const a of attachments) {
    if (!a.batchId) continue;
    const arr = receiptsByBatch.get(a.batchId) ?? [];
    arr.push({ id: a.id, originalName: a.originalName });
    receiptsByBatch.set(a.batchId, arr);
  }

  // Story 4.3: 배치에 속한 수령확인(RECEIVED) 신청의 물품 실물 사진 — 관리자가 처리 이력에서
  // 신청자·품목별로 확인할 수 있게 묶는다(물품 사진 = requestId, 관리자 조회 허용).
  const batchRequests = await prisma.purchaseRequest.findMany({
    where: { batchId: { in: batches.map((b) => b.id) }, status: "RECEIVED" },
    select: {
      id: true,
      batchId: true,
      itemUrl: true,
      requester: { select: { name: true } },
    },
  });
  const productAtt = batchRequests.length
    ? await prisma.attachment.findMany({
        where: {
          requestId: { in: batchRequests.map((r) => r.id) },
          type: "PRODUCT",
        },
        select: { id: true, requestId: true },
      })
    : [];
  const photosByRequest = new Map<string, { id: string }[]>();
  for (const a of productAtt) {
    if (!a.requestId) continue;
    const arr = photosByRequest.get(a.requestId) ?? [];
    arr.push({ id: a.id });
    photosByRequest.set(a.requestId, arr);
  }
  const hostOf = (url: string): string => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };
  const productsByBatch = new Map<
    string,
    { requestId: string; label: string; photos: { id: string }[] }[]
  >();
  for (const r of batchRequests) {
    if (!r.batchId) continue;
    const photos = photosByRequest.get(r.id) ?? [];
    if (photos.length === 0) continue;
    const arr = productsByBatch.get(r.batchId) ?? [];
    arr.push({
      requestId: r.id,
      label: `${r.requester.name} · ${hostOf(r.itemUrl)}`,
      photos,
    });
    productsByBatch.set(r.batchId, arr);
  }

  const history: BatchHistoryItem[] = batches.map((b) => ({
    id: b.id,
    closedAt: b.closedAt,
    status: b.status as PurchaseBatchStatusLiteral,
    totalAmount: b.totalAmount,
    note: b.note,
    receipts: receiptsByBatch.get(b.id) ?? [],
    products: productsByBatch.get(b.id) ?? [],
  }));

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />
      <PurchaseAdminNav />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">구매 취합 & 일괄 결제</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원들의 온라인 구매 신청을 정기 일정에 모아 한 번에 결제 처리합니다.
          이 페이지를 열면 현재 신청들이 신청자별로 자동 취합되어 보입니다(별도
          마감 작업 없이 버튼으로 결제·이월).
        </p>

        {/* 일정 설정 */}
        <section className="mt-8">
          <h3 className="text-lg font-semibold text-brand-navy">취합 일정</h3>
          <div className="mt-3 rounded-lg border border-gray-200 p-4">
            <ScheduleConfigForm
              weekday={weekday}
              cutoffTime={cutoffTime}
              nextCutoffLabel={nextCutoffLabel}
            />
          </div>
        </section>

        {/* 취합 목록 + 일괄 결제 */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            취합 대기 신청 ({pending.length}건 · 예상 합계{" "}
            {pendingTotal.toLocaleString("ko-KR")}원)
          </h3>
          {groups.length === 0 ? (
            <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              현재 취합 대기 중인 신청이 없습니다.
            </p>
          ) : (
            <div className="mt-4">
              <BatchPaymentForm groups={groups} />
            </div>
          )}
        </section>

        {/* 이월 */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            이번 주기 이월
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            담당자 부재 등으로 이번 주기에 결제하지 못할 때 사용합니다. 신청은
            그대로 남아 다음 주기에 다시 취합됩니다.
          </p>
          <div className="mt-3 rounded-lg border border-gray-200 p-4">
            <CarryOverButton />
          </div>
        </section>

        {/* 이력 */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">처리 이력</h3>
          <p className="mt-1 text-xs text-gray-500">
            증빙 보관 기준(5년) 내의 처리 이력을 월별로 모두 표시합니다.
          </p>
          <PurchaseBatchHistory batches={history} />
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
