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

// 과거 배치 이력 (서버 컴포넌트) — 마감일·상태 배지·총액·메모·영수증 링크.
// 영수증 링크는 /api/files/[id] 로 관리자만 접근 가능(배치 영수증 권한 분기).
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

  return (
    <ul className="mt-3 flex flex-col gap-3">
      {batches.map((b) => {
        const isPaid = b.status === "PAID";
        return (
          <li
            key={b.id}
            className="rounded-lg border border-gray-200 bg-white p-4"
          >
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
              <span className="text-sm text-gray-500">
                {kstDateTime(b.closedAt)}
              </span>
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
          </li>
        );
      })}
    </ul>
  );
}
