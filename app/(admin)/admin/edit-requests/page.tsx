import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/nav/AppHeader";
import { toYmdKst } from "@/lib/domain/expense";
import {
  validateProposedChanges,
  requestTypeLabel,
  EDITABLE_FIELD_LABEL,
  type ProposedChanges,
  type EditableField,
  type ExpenseCategoryValue,
} from "@/lib/domain/edit-request";
import {
  PendingEditRequestsList,
  type PendingEditItem,
  type EditDiffRow,
} from "@/components/admin/edit-requests/PendingEditRequestsList";
import {
  AdminDirectExpenseForm,
  type AdminTargetExpense,
} from "@/components/admin/edit-requests/AdminDirectExpenseForm";
import {
  AdminExpensePicker,
  type PickerExpense,
} from "@/components/admin/edit-requests/AdminExpensePicker";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<ExpenseCategoryValue, string> = {
  PERSONAL_SNACK: "개인 간식비",
  TEAM_DINNER: "회식비",
  COMMON_WELFARE: "공용 복지비",
};

function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

// 원 내역 현재값 → 필드별 표시 문자열(diff before).
function currentValueOf(
  field: EditableField,
  e: {
    amount: number;
    paidAtYmd: string;
    merchant: string;
    items: string | null;
    memo: string | null;
    dinnerRound: string | null;
  },
): string {
  switch (field) {
    case "amount":
      return formatKrw(e.amount);
    case "paidAt":
      return e.paidAtYmd;
    case "merchant":
      return e.merchant;
    case "items":
      return e.items ?? "";
    case "memo":
      return e.memo ?? "";
    case "dinnerRound":
      return e.dinnerRound ?? "";
  }
}

// 변경 제안값 → 표시 문자열(diff after).
function proposedValueOf(field: EditableField, p: ProposedChanges): string {
  switch (field) {
    case "amount":
      return p.amount !== undefined && Number.isFinite(p.amount)
        ? formatKrw(p.amount)
        : "";
    case "paidAt":
      return p.paidAt ?? "";
    case "merchant":
      return (p.merchant ?? "").trim();
    case "items":
      return (p.items ?? "").trim();
    case "memo":
      return (p.memo ?? "").trim();
    case "dinnerRound":
      return (p.dinnerRound ?? "").trim();
  }
}

// 관리자 수정·삭제 요청 검토 화면 (URL /admin/edit-requests, Story 5.1).
//  - 접근 보호: 미들웨어(/admin/:path*) + (admin)/layout.tsx + requireRole = 3중 방어.
//  - 섹션 A: 직원 수정·삭제 요청 대기(PENDING) → 승인/반려(원 내역·사유·diff 표시).
//  - 섹션 B: 관리자 직접 수정·삭제(AC5). 정산/내역 화면의 "수정·삭제" 링크로 들어오면
//    ?expenseId= 로 대상 내역이 자동 지정된다(본격 브라우징은 5.2 정산 대시보드 소유, D8).
export default async function EditRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ expenseId?: string; employee?: string }>;
}) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;

  // 대상 내역(?expenseId=) — ACTIVE 만 자동 지정. 없거나 이미 처리된 건은 notFound 안내.
  let target: AdminTargetExpense | undefined;
  let targetNotFound = false;
  const requestedId = sp.expenseId?.trim();
  if (requestedId) {
    const e = await prisma.expense.findUnique({
      where: { id: requestedId },
      select: {
        id: true,
        category: true,
        amount: true,
        paidAt: true,
        merchant: true,
        items: true,
        memo: true,
        dinnerRound: true,
        status: true,
        payer: { select: { name: true } },
      },
    });
    if (e && e.status === "ACTIVE") {
      target = {
        id: e.id,
        category: e.category,
        categoryLabel: CATEGORY_LABEL[e.category],
        payerName: e.payer.name,
        amount: e.amount,
        paidAtYmd: toYmdKst(e.paidAt),
        merchant: e.merchant,
        items: e.items,
        memo: e.memo,
        dinnerRound: e.dinnerRound,
      };
    } else {
      targetNotFound = true;
    }
  }

  // 대상이 없으면 "직원 선택 → 내역 목록" 고르기 화면을 위한 데이터 조회.
  let employees: { id: string; name: string }[] = [];
  let pickerExpenses: PickerExpense[] = [];
  let selectedEmployeeId: string | undefined;
  if (!target) {
    employees = await prisma.user.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    // 선택 직원은 명단 화이트리스트로 검증.
    selectedEmployeeId = employees.some((e) => e.id === sp.employee)
      ? sp.employee
      : undefined;
    if (selectedEmployeeId) {
      const rows = await prisma.expense.findMany({
        where: { payerId: selectedEmployeeId, status: "ACTIVE" },
        orderBy: { paidAt: "desc" },
        take: 100, // 최근 100건(8명·월 규모라 충분).
        select: {
          id: true,
          category: true,
          amount: true,
          paidAt: true,
          merchant: true,
        },
      });
      pickerExpenses = rows.map((r) => ({
        id: r.id,
        category: r.category,
        amount: r.amount,
        paidAtYmd: toYmdKst(r.paidAt),
        merchant: r.merchant,
      }));
    }
  }

  const pending = await prisma.editRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      type: true,
      reason: true,
      proposedChanges: true,
      createdAt: true,
      requester: { select: { name: true } },
      expense: {
        select: {
          category: true,
          amount: true,
          paidAt: true,
          merchant: true,
          items: true,
          memo: true,
          dinnerRound: true,
          payer: { select: { name: true } },
        },
      },
    },
  });

  const items: PendingEditItem[] = pending.map((r) => {
    const e = r.expense;
    const paidAtYmd = toYmdKst(e.paidAt);
    const current = {
      amount: e.amount,
      paidAtYmd,
      merchant: e.merchant,
      items: e.items,
      memo: e.memo,
      dinnerRound: e.dinnerRound,
    };

    // EDIT 요청은 변경되는 필드만 diff(전→후)로 표시. DELETE 는 diff 없음.
    let diff: EditDiffRow[] = [];
    if (r.type === "EDIT") {
      const proposed = (r.proposedChanges ?? {}) as ProposedChanges;
      const v = validateProposedChanges(
        {
          category: e.category,
          amount: e.amount,
          merchant: e.merchant,
          items: e.items,
          memo: e.memo,
          dinnerRound: e.dinnerRound,
          paidAtYmd,
          yearMonth: "", // diff 표시용 — yearMonth 검증은 승인 시 서비스가 재수행.
        },
        proposed,
      );
      diff = v.changedFields.map((f) => ({
        label: EDITABLE_FIELD_LABEL[f],
        before: currentValueOf(f, current),
        after: proposedValueOf(f, proposed),
      }));
    }

    // 회차·품목·메모 한 줄 요약(원 내역 식별 보조).
    const detailParts: string[] = [];
    if (e.dinnerRound) detailParts.push(`회차: ${e.dinnerRound}`);
    if (e.items) detailParts.push(`품목: ${e.items}`);
    if (e.memo) detailParts.push(`메모: ${e.memo}`);

    return {
      id: r.id,
      typeLabel: requestTypeLabel(r.type),
      isDelete: r.type === "DELETE",
      reason: r.reason,
      createdAt: r.createdAt,
      requesterName: r.requester.name,
      categoryLabel: CATEGORY_LABEL[e.category],
      payerName: e.payer.name,
      amount: e.amount,
      paidAtYmd,
      merchant: e.merchant,
      detail: detailParts.join(" · "),
      diff,
    };
  });

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <AppHeader name={user.name ?? ""} role={user.role} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <h2 className="text-2xl font-bold text-brand-navy">수정·삭제 요청</h2>
        <p className="mt-1 text-sm text-gray-500">
          직원이 올린 수정·삭제 요청을 검토합니다. 승인하면 변경이 반영되고 개인
          잔액·공동 예산이 재계산됩니다. 승인은 되돌리기 어려우니 확인 후 진행해 주세요.
        </p>

        {/* 섹션 A: 요청 대기 */}
        <section className="mt-8">
          <h3 className="text-lg font-semibold text-brand-navy">
            요청 대기 ({items.length}건)
          </h3>
          <PendingEditRequestsList items={items} />
        </section>

        {/* 섹션 B: 관리자 직접 수정·삭제(최소 UI) */}
        <section className="mt-10">
          <h3 className="text-lg font-semibold text-brand-navy">
            관리자 직접 수정·삭제
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            요청 없이도 관리자 권한으로 내역을 직접 수정·삭제할 수 있습니다(AC5).
            직원을 골라 내역을 선택하거나, 월말 정산 화면의 “수정·삭제”로 들어옵니다.
          </p>
          <div className="mt-3">
            {target ? (
              // 대상 지정됨 → 현재값이 채워진 수정·삭제 폼.
              <AdminDirectExpenseForm key={target.id} target={target} />
            ) : (
              // 대상 고르기 → 직원 선택 후 그 직원의 내역 목록에서 선택.
              <AdminExpensePicker
                employees={employees}
                selectedEmployeeId={selectedEmployeeId}
                expenses={pickerExpenses}
                notFound={targetNotFound}
              />
            )}
          </div>
        </section>
      </main>

      <footer className="px-5 py-4 text-center text-xs text-gray-400">
        © 데카사이트 (Decasight)
      </footer>
    </div>
  );
}
