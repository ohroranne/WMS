// 내 개인 간식비 사용 내역 풀 목록 카드 (Story 2.2 AC3).
// 서버 컴포넌트. 등록 페이지 하단의 RecentPersonalExpenses 와 분리(분리 사유: 스토리 Task 5 노트).

import Link from "next/link";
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
  status: ExpenseStatus;
  hasPendingRequest: boolean;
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

export function MyPersonalExpensesList({ items }: { items: ListItem[] }) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-500">
        아직 등록한 내역이 없습니다.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => {
        const photo = item.attachments[0];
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
                <p className="font-medium text-brand-navy">{item.merchant}</p>
                <StatusBadge status={item.status} />
              </div>
              <p className="mt-0.5 text-xs text-gray-500">
                {formatKstYmd(item.paidAt)} · {formatKrw(item.amount)}
              </p>
              {item.memo && (
                <p className="mt-1 text-xs text-gray-600">{item.memo}</p>
              )}
              {item.status === "ACTIVE" && (
                <div className="mt-1.5 text-right">
                  <Link
                    href={`/expenses/personal/${item.id}/refund`}
                    className="text-xs text-brand-blue hover:underline"
                  >
                    환불 등록
                  </Link>
                </div>
              )}
              {/* Story 5.1 — 본인 ACTIVE 내역 수정·삭제 요청(직접 변경 불가, 요청만). */}
              {item.status === "ACTIVE" &&
                (item.hasPendingRequest ? (
                  <PendingRequestBadge />
                ) : (
                  <EditDeleteRequestForm
                    expense={{
                      id: item.id,
                      category: "PERSONAL_SNACK",
                      amount: item.amount,
                      paidAtYmd: formatKstYmd(item.paidAt),
                      merchant: item.merchant,
                      items: null,
                      memo: item.memo,
                      dinnerRound: null,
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
