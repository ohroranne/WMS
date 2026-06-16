// 관리자 직접 수정·삭제 — 대상 고르기(서버 컴포넌트, Story 5.1 D8 + Epic5 UX 개선).
// 직원을 드롭다운에서 고르면 그 직원의 ACTIVE 사용 내역이 목록으로 뜨고, 각 줄의 "수정·삭제"를
// 누르면 ?expenseId= 로 대상이 지정돼 현재값이 채워진 수정/삭제 폼이 나타난다(긴 ID 손입력 불필요).

import Link from "next/link";
import type { ExpenseCategoryValue } from "@/lib/domain/edit-request";

const CATEGORY_LABEL: Record<ExpenseCategoryValue, string> = {
  PERSONAL_SNACK: "개인 간식비",
  TEAM_DINNER: "회식비",
  COMMON_WELFARE: "공용 복지비",
};

function krw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export type PickerExpense = {
  id: string;
  category: ExpenseCategoryValue;
  amount: number;
  paidAtYmd: string;
  merchant: string;
};

export function AdminExpensePicker({
  employees,
  selectedEmployeeId,
  expenses,
  notFound = false,
}: {
  employees: { id: string; name: string }[];
  selectedEmployeeId?: string;
  expenses: PickerExpense[];
  notFound?: boolean;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      {notFound ? (
        <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          지정한 내역을 찾을 수 없거나 이미 처리(환불·삭제)된 내역입니다. 아래에서 직원을
          골라 다시 선택해 주세요.
        </p>
      ) : null}

      {/* 직원 선택(GET 폼 — 새로고침·공유 가능). 선택 후 [내역 보기]. */}
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-gray-700">직원 선택</span>
          <select
            name="employee"
            defaultValue={selectedEmployeeId ?? ""}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
          >
            <option value="">직원을 선택하세요</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue"
        >
          내역 보기
        </button>
      </form>

      {/* 선택된 직원의 사용 내역 목록 */}
      {selectedEmployeeId ? (
        expenses.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500">
            이 직원의 사용 내역이 없습니다.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {expenses.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
                    {CATEGORY_LABEL[e.category]}
                  </span>
                  <span className="text-gray-500">{e.paidAtYmd}</span>
                  <span className="text-gray-700">{krw(e.amount)}</span>
                  <span className="text-gray-700">{e.merchant}</span>
                </div>
                <Link
                  href={`/admin/edit-requests?expenseId=${encodeURIComponent(e.id)}`}
                  className="shrink-0 rounded-md border border-brand-navy px-3 py-1.5 text-xs font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
                >
                  수정·삭제
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : (
        <p className="mt-3 text-xs text-gray-500">
          직원을 선택하면 그 직원의 사용 내역이 목록으로 나타납니다. 각 줄의{" "}
          <b>수정·삭제</b>를 누르면 현재 값이 채워진 수정·삭제 화면으로 바로 이동합니다.{" "}
          (월말 정산 화면의 누락·중복 건에서 <b>수정·삭제</b>를 눌러도 같은 화면으로
          이동합니다.)
        </p>
      )}
    </div>
  );
}
