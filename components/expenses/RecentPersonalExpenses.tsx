// 내 최근 등록 내역(최대 5건) 카드형 미니 목록 (Story 2.1).
// 정식 "내 내역" 페이지는 Story 2.2 에서 별도로 만든다.

type RecentItem = {
  id: string;
  amount: number;
  paidAt: Date;
  merchant: string;
  attachments: { id: string; mimeType: string }[];
};

function formatKstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function RecentPersonalExpenses({ recent }: { recent: RecentItem[] }) {
  if (recent.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">
        아직 등록한 내역이 없습니다.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {recent.map((item) => {
        const photo = item.attachments[0];
        return (
          <li
            key={item.id}
            className="flex items-center gap-3 rounded-md border border-gray-200 bg-white p-3"
          >
            {photo ? (
              // 사내 디스크 + 권한 검증 라우트 → next/image 가 아니라 plain <img>
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${photo.id}`}
                alt=""
                loading="lazy"
                className="h-14 w-14 flex-shrink-0 rounded object-cover"
              />
            ) : (
              <div className="h-14 w-14 flex-shrink-0 rounded bg-gray-100" />
            )}
            <div className="flex-1 text-sm">
              <p className="font-medium text-brand-navy">{item.merchant}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                {formatKstYmd(item.paidAt)} · {formatKrw(item.amount)}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
