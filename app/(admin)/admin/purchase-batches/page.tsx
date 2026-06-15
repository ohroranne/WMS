import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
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
  const batches = await prisma.purchaseBatch.findMany({
    orderBy: { closedAt: "desc" },
    take: 50,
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
  const history: BatchHistoryItem[] = batches.map((b) => ({
    id: b.id,
    closedAt: b.closedAt,
    status: b.status as PurchaseBatchStatusLiteral,
    totalAmount: b.totalAmount,
    note: b.note,
    receipts: receiptsByBatch.get(b.id) ?? [],
  }));

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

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
          <PurchaseBatchHistory batches={history} />
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
