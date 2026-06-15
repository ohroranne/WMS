// Story 3.2 AC5 — 회식비 사용 내역 공유 목록 카드 (서버 컴포넌트).
// 개인 목록(MyPersonalExpensesList) 패턴 답습 + 회식비 특화(회차·참석자·등록자).

import type { ExpenseStatus } from "@prisma/client";
import {
  EditDeleteRequestForm,
  PendingRequestBadge,
} from "@/components/expenses/EditDeleteRequestForm";

type ListItem = {
  id: string;
  amount: number;
  paidAt: Date;
  merchant: string;
  memo: string | null;
  dinnerRound: string | null;
  status: ExpenseStatus;
  payerId: string;
  hasPendingRequest: boolean;
  payer: { name: string };
  attachments: { id: string; mimeType: string }[];
  attendees: { name: string }[];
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

function StatusBadge({ status }: { status: ExpenseStatus }) {
  if (status === "ACTIVE") {
    return (
      <span className="rounded-full bg-brand-cyan/15 px-2 py-0.5 text-xs text-brand-navy">
        등록됨
      </span>
    );
  }
  if (status === "REFUNDED") {
    return (
      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
        환불됨
      </span>
    );
  }
  return (
    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
      취소
    </span>
  );
}

export function TeamDinnerExpensesList({
  items,
  currentUserId,
}: {
  items: ListItem[];
  currentUserId: string;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-500">
        아직 등록된 회식비 내역이 없습니다.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => {
        const photo = item.attachments[0];
        const attendeeNames = item.attendees.map((a) => a.name).join(", ");
        return (
          <li
            key={item.id}
            className="flex items-start gap-3 rounded-md border border-gray-200 bg-white p-3"
          >
            {photo ? (
              // 사내 디스크 + 권한 검증 라우트 → next/image 가 아니라 plain <img>
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${photo.id}`}
                alt=""
                loading="lazy"
                className="h-16 w-16 flex-shrink-0 rounded object-cover"
              />
            ) : (
              <div className="h-16 w-16 flex-shrink-0 rounded bg-gray-100" />
            )}
            <div className="flex-1 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-brand-navy">
                  {formatKstYmd(item.paidAt)} · {formatKrw(item.amount)}
                </p>
                <StatusBadge status={item.status} />
              </div>
              <p className="mt-0.5 text-xs text-gray-600">
                {item.merchant}
                {item.dinnerRound ? ` · ${item.dinnerRound}` : ""}
              </p>
              <p className="mt-1 text-xs text-gray-600">
                참석 {item.attendees.length}명
                {attendeeNames ? `: ${attendeeNames}` : ""}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                등록자: {item.payer.name}
              </p>
              {/* Story 5.1 — 본인이 등록한 ACTIVE 회식비만 수정·삭제 요청 가능. */}
              {item.status === "ACTIVE" &&
                item.payerId === currentUserId &&
                (item.hasPendingRequest ? (
                  <PendingRequestBadge />
                ) : (
                  <EditDeleteRequestForm
                    expense={{
                      id: item.id,
                      category: "TEAM_DINNER",
                      amount: item.amount,
                      paidAtYmd: formatKstYmd(item.paidAt),
                      merchant: item.merchant,
                      items: null,
                      memo: item.memo,
                      dinnerRound: item.dinnerRound,
                    }}
                  />
                ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
