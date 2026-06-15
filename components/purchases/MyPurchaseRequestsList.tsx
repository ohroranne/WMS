import {
  PURCHASE_STATUS_LABEL,
  isCancellablePurchase,
  type PurchaseRequestStatus,
} from "@/lib/domain/purchase-request";
import { PurchaseCancelButton } from "@/components/purchases/PurchaseCancelButton";

// Story 4.1 — 본인 구매 신청 목록(서버 컴포넌트). 각 행: 품목 링크·수량·예상/예약 금액·
// 상태 배지·신청일. REQUESTED(취소 가능) 행에만 취소 버튼 노출.
// Story 4.3: 신청일 기준 월별로 묶어 표시(누적돼도 스캔 쉽게) + 수령 물품 사진은 썸네일.
export type PurchaseRequestRow = {
  id: string;
  itemUrl: string;
  quantity: number;
  estimatedAmount: number;
  reservedAmount: number;
  status: PurchaseRequestStatus;
  createdAt: Date;
  // Story 4.2: 결제완료(PURCHASED) 행의 실제 결제액(SPEND 절댓값). 그 외엔 null.
  paidAmount?: number | null;
  // Story 4.2: 결제완료 신청이 속한 배치의 영수증(직원 조회용). 그 외엔 빈 배열.
  receipts?: { id: string; originalName: string }[];
  // Story 4.3: 수령 확인(RECEIVED) 시각. 미수령은 null.
  receivedAt?: Date | null;
  // Story 4.3: 수령 확인 시 첨부한 물품 실물 사진들(PRODUCT). 그 외엔 빈 배열.
  productPhotos?: { id: string }[];
};

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

function formatKstDate(d: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// 그룹 키("2026-06")와 표시 라벨("2026년 6월") — 신청일 KST 기준.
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

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const STATUS_BADGE_CLS: Record<PurchaseRequestStatus, string> = {
  REQUESTED: "bg-blue-50 text-blue-700",
  BATCHED: "bg-amber-50 text-amber-700",
  PURCHASED: "bg-indigo-50 text-indigo-700",
  RECEIVED: "bg-green-50 text-green-700",
  CANCELLED: "bg-gray-100 text-gray-500",
  RETURNED: "bg-gray-100 text-gray-500",
};

export function MyPurchaseRequestsList({
  items,
}: {
  items: PurchaseRequestRow[];
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-200 px-4 py-8 text-center text-sm text-gray-500">
        아직 신청한 구매가 없습니다. 위에서 첫 구매를 신청해 보세요.
      </p>
    );
  }

  // 신청일 기준 월별 그룹(items 는 최신순 → 그룹도 최신 월부터 자연 정렬).
  const groups: {
    key: string;
    label: string;
    rows: PurchaseRequestRow[];
  }[] = [];
  for (const item of items) {
    const key = kstYearMonthKey(item.createdAt);
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, label: kstYearMonthLabel(item.createdAt), rows: [] };
      groups.push(group);
    }
    group.rows.push(item);
  }

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.key}>
          <h4 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-brand-navy">
            {group.label}
            <span className="text-xs font-normal text-gray-400">
              {group.rows.length}건
            </span>
          </h4>
          <ul className="flex flex-col gap-3">
            {group.rows.map((item) => (
              <RequestRow key={item.id} item={item} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function RequestRow({ item }: { item: PurchaseRequestRow }) {
  return (
    <li className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <span
            className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_CLS[item.status]}`}
          >
            {PURCHASE_STATUS_LABEL[item.status]}
          </span>
          <a
            href={item.itemUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 block truncate text-sm font-medium text-brand-blue hover:underline"
            title={item.itemUrl}
          >
            {hostOf(item.itemUrl)}
          </a>
          <p className="mt-1 text-xs text-gray-600">
            수량 {item.quantity.toLocaleString("ko-KR")}개 · 예상{" "}
            {formatKrw(item.estimatedAmount)}
            {item.status === "REQUESTED" && (
              <> · 예약 {formatKrw(item.reservedAmount)}</>
            )}
            {item.status === "PURCHASED" && item.paidAmount != null && (
              <> · 결제 {formatKrw(item.paidAmount)}</>
            )}
          </p>
          <p className="mt-1 text-xs text-gray-400">
            신청일 {formatKstDate(item.createdAt)}
          </p>

          {item.status === "PURCHASED" &&
          item.receipts &&
          item.receipts.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-2">
              {item.receipts.map((r) => (
                <a
                  key={r.id}
                  href={`/api/files/${r.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-brand-blue underline"
                >
                  영수증 보기
                </a>
              ))}
            </div>
          ) : null}

          {item.status === "RECEIVED" ? (
            <>
              {item.receivedAt ? (
                <p className="mt-1 text-xs text-gray-500">
                  수령일 {formatKstDate(item.receivedAt)}
                </p>
              ) : null}
              {item.productPhotos && item.productPhotos.length > 0 ? (
                <div className="mt-1.5">
                  <p className="text-xs text-gray-500">물품 사진</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {item.productPhotos.map((p, i) => (
                      <a
                        key={p.id}
                        href={`/api/files/${p.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`물품 사진 ${i + 1} 크게 보기`}
                        className="block h-16 w-16 overflow-hidden rounded border border-gray-200 hover:opacity-90"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/files/${p.id}`}
                          alt={`물품 사진 ${i + 1}`}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
              {item.receipts && item.receipts.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {item.receipts.map((r) => (
                    <a
                      key={r.id}
                      href={`/api/files/${r.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-brand-blue underline"
                    >
                      영수증 보기
                    </a>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        {isCancellablePurchase(item.status) && (
          <PurchaseCancelButton requestId={item.id} />
        )}
      </div>
    </li>
  );
}
