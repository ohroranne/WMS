import {
  BATCH_STATUS_LABEL,
  type PurchaseBatchStatusLiteral,
} from "@/lib/domain/purchase-batch";

export type BatchHistoryItem = {
  id: string;
  closedAt: Date;
  status: PurchaseBatchStatusLiteral;
  totalAmount: number;
  note: string | null;
  receipts: { id: string; originalName: string }[];
  // Story 4.3: 배치에 속한 수령확인 신청의 물품 실물 사진(신청자·품목별 묶음).
  products: { requestId: string; label: string; photos: { id: string }[] }[];
};

function kstDateTime(d: Date): string {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  const hhmm = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${ymd} ${hhmm}`;
}

// 그룹 키("2026-06")와 표시 라벨("2026년 6월") — 처리일(closedAt) KST 기준.
function kstYearMonthKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).format(d);
}
function kstYearMonthLabel(d: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
  }).format(d);
}

// 과거 배치 이력 (서버 컴포넌트) — 처리일 기준 월별로 묶어 표시(누적돼도 스캔 쉽게).
// 각 카드: 상태 배지·처리일시·총액·메모·영수증 링크·수령 물품 사진 썸네일.
// 영수증/물품 사진 링크는 /api/files/[id] 로 관리자 접근 가능(권한 분기).
export function PurchaseBatchHistory({
  batches,
}: {
  batches: BatchHistoryItem[];
}) {
  if (batches.length === 0) {
    return (
      <p className="mt-3 rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
        아직 처리한 취합 이력이 없습니다.
      </p>
    );
  }

  // 처리일 기준 월별 그룹(batches 는 closedAt 최신순 → 그룹도 최신 월부터 자연 정렬).
  const groups: { key: string; label: string; rows: BatchHistoryItem[] }[] = [];
  for (const b of batches) {
    const key = kstYearMonthKey(b.closedAt);
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, label: kstYearMonthLabel(b.closedAt), rows: [] };
      groups.push(group);
    }
    group.rows.push(b);
  }

  return (
    <div className="mt-3 flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.key}>
          <h4 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-brand-navy">
            {group.label}
            <span className="text-xs font-normal text-gray-400">
              {group.rows.length}건
            </span>
          </h4>
          <ul className="flex flex-col gap-3">
            {group.rows.map((b) => (
              <BatchCard key={b.id} batch={b} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function BatchCard({ batch: b }: { batch: BatchHistoryItem }) {
  const isPaid = b.status === "PAID";
  return (
    <li className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            isPaid
              ? "bg-green-100 text-green-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {BATCH_STATUS_LABEL[b.status]}
        </span>
        <span className="text-sm text-gray-500">{kstDateTime(b.closedAt)}</span>
        {isPaid ? (
          <span className="ml-auto text-sm font-semibold text-brand-navy">
            총 {b.totalAmount.toLocaleString("ko-KR")}원
          </span>
        ) : null}
      </div>

      {b.note ? (
        <p className="mt-2 text-sm text-gray-600">{b.note}</p>
      ) : null}

      {b.receipts.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {b.receipts.map((r) => (
            <a
              key={r.id}
              href={`/api/files/${r.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-brand-blue underline"
            >
              영수증: {r.originalName}
            </a>
          ))}
        </div>
      ) : null}

      {b.products.length > 0 ? (
        <div className="mt-2 border-t border-gray-100 pt-2">
          <p className="text-xs font-medium text-gray-500">수령 물품 사진</p>
          <ul className="mt-1 flex flex-col gap-2">
            {b.products.map((p) => (
              <li key={p.requestId} className="flex flex-col gap-1">
                <span className="text-xs text-gray-600">{p.label}</span>
                <div className="flex flex-wrap gap-1.5">
                  {p.photos.map((ph, i) => (
                    <a
                      key={ph.id}
                      href={`/api/files/${ph.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`물품 사진 ${i + 1} 크게 보기`}
                      className="block h-16 w-16 overflow-hidden rounded border border-gray-200 hover:opacity-90"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/files/${ph.id}`}
                        alt={`물품 사진 ${i + 1}`}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}
