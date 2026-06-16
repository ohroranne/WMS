"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { assertMonthOpen } from "@/lib/services/monthly-close-service";
import { toYmdKst } from "@/lib/domain/expense";
import {
  canAdminReview,
  type ExpenseCategoryValue,
  type ProposedChanges,
} from "@/lib/domain/edit-request";
import {
  applyApprovedDelete,
  applyApprovedEdit,
  EDIT_SERVICE_ERROR,
  type ServiceExpense,
} from "@/lib/services/edit-request-service";

// ─── Story 5.1: 관리자 검토·직접 수정/삭제 액션 (AC3·AC4·AC5) ──────────────
// · reviewEditRequest: 직원 요청을 승인/반려. 승인 시 동일 서비스 함수로 재계산(AC4).
// · adminEditExpense / adminDeleteExpense: 요청 없이 관리자가 직접 변경(AC5).
//   AC4·AC5 는 같은 applyApprovedEdit/applyApprovedDelete 를 호출 — 재계산 단일화(D6).
// 모든 액션 첫 줄 requireRole("ADMIN"). 상태 전이는 race 보호(updateMany where 기대상태).

export type ReviewState = { ok: boolean; message?: string };

// 원 내역 조회 공통 select — ServiceExpense 구성에 필요한 필드.
const EXPENSE_SELECT = {
  id: true,
  payerId: true,
  category: true,
  amount: true,
  paidAt: true,
  merchant: true,
  items: true,
  memo: true,
  dinnerRound: true,
  status: true,
  yearMonth: true,
} as const;

type ExpenseRow = {
  id: string;
  payerId: string;
  category: ExpenseCategoryValue;
  amount: number;
  paidAt: Date;
  merchant: string;
  items: string | null;
  memo: string | null;
  dinnerRound: string | null;
  yearMonth: string;
};

// 조회 행 → 서비스 스냅샷.
function toServiceExpense(e: ExpenseRow): ServiceExpense {
  return {
    id: e.id,
    payerId: e.payerId,
    category: e.category,
    amount: e.amount,
    yearMonth: e.yearMonth,
    paidAtYmd: toYmdKst(e.paidAt),
    merchant: e.merchant,
    items: e.items,
    memo: e.memo,
    dinnerRound: e.dinnerRound,
  };
}

// 카테고리별 직원 목록 경로.
function listPathFor(category: ExpenseCategoryValue): string {
  if (category === "PERSONAL_SNACK") return "/expenses/personal";
  if (category === "TEAM_DINNER") return "/expenses/team-dinner";
  return "/expenses/common-welfare";
}

// 변경·재계산 반영 후 갱신할 화면들.
function revalidateAfterChange(category: ExpenseCategoryValue): void {
  revalidatePath("/admin/edit-requests");
  revalidatePath(listPathFor(category));
  revalidatePath("/dashboard");
  revalidatePath("/common-budget");
}

// 폼에 렌더된 필드만 proposed 로 수집(직원 요청 액션과 동일 규칙).
function buildProposed(formData: FormData): ProposedChanges {
  const proposed: ProposedChanges = {};
  const get = (k: string): string | null => {
    const v = formData.get(k);
    return typeof v === "string" ? v : null;
  };
  const amountRaw = get("amount");
  if (amountRaw !== null) {
    const t = amountRaw.trim();
    proposed.amount = /^\d+$/.test(t) ? Number.parseInt(t, 10) : Number.NaN;
  }
  const paidAt = get("paidAt");
  if (paidAt !== null) proposed.paidAt = paidAt.trim();
  const merchant = get("merchant");
  if (merchant !== null) proposed.merchant = merchant;
  const items = get("items");
  if (items !== null) proposed.items = items;
  const memo = get("memo");
  if (memo !== null) proposed.memo = memo;
  const dinnerRound = get("dinnerRound");
  if (dinnerRound !== null) proposed.dinnerRound = dinnerRound;
  return proposed;
}

// 서비스 throw → 사용자 메시지.
function mapServiceError(error: unknown, where: string): ReviewState {
  if (error instanceof Error) {
    if (error.message === EDIT_SERVICE_ERROR.INSUFFICIENT) {
      return {
        ok: false,
        message:
          "금액 증가로 가용 잔액·예산을 초과해 처리할 수 없습니다. 반려하거나 직원에게 수정 요청을 안내해 주세요.",
      };
    }
    if (error.message === EDIT_SERVICE_ERROR.NOT_ACTIVE) {
      return {
        ok: false,
        message:
          "원 내역이 이미 변경(환불·삭제)되어 처리할 수 없습니다. 새로고침 후 다시 확인해 주세요.",
      };
    }
    if (error.message === EDIT_SERVICE_ERROR.VALIDATION) {
      return {
        ok: false,
        message:
          "수정 내용이 더 이상 유효하지 않습니다. 새로고침 후 다시 확인해 주세요.",
      };
    }
    if (error.message === "REVIEW_RACE") {
      return { ok: false, message: "이미 처리된 요청입니다." };
    }
  }
  console.error(`[${where}] 처리 실패:`, error);
  return {
    ok: false,
    message: "처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
  };
}

// ─── 요청 승인/반려 (AC3·AC4) ──────────────────────────────────────────────
const ReviewInput = z.object({
  requestId: z.string().trim().min(1, "요청 식별자가 필요합니다."),
  decision: z.enum(["APPROVE", "REJECT"]),
});

export async function reviewEditRequest(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const admin = await requireRole("ADMIN");

  const parsed = ReviewInput.safeParse({
    requestId: formData.get("requestId") ?? "",
    decision: formData.get("decision") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { requestId, decision } = parsed.data;

  // 요청 + 원 내역 조회.
  const req = await prisma.editRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      status: true,
      type: true,
      proposedChanges: true,
      expense: { select: EXPENSE_SELECT },
    },
  });
  if (!req) {
    return { ok: false, message: "요청을 찾을 수 없습니다." };
  }
  const guard = canAdminReview({ status: req.status });
  if (!guard.ok) {
    return { ok: false, message: guard.reason };
  }

  const now = new Date();

  // ── 반려: 원장·내역 무변동, 상태만 REJECTED ──
  if (decision === "REJECT") {
    try {
      await prisma.$transaction(async (tx) => {
        const moved = await tx.editRequest.updateMany({
          where: { id: requestId, status: "PENDING" },
          data: { status: "REJECTED", reviewedById: admin.id, reviewedAt: now },
        });
        if (moved.count === 0) throw new Error("REVIEW_RACE");
      });
    } catch (error) {
      return mapServiceError(error, "reviewEditRequest:reject");
    }
    revalidateAfterChange(req.expense.category);
    return { ok: true, message: "요청을 반려했습니다." };
  }

  // 마감 월 차단 (Story 5.3) — 승인(반영)만 차단. 반려는 원장·내역 무변동이라 마감 후에도 허용.
  try {
    await assertMonthOpen(req.expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // ── 승인: 상태 전이 + 동일 서비스 함수로 재계산 ──
  const svc = toServiceExpense(req.expense);
  try {
    await prisma.$transaction(async (tx) => {
      const moved = await tx.editRequest.updateMany({
        where: { id: requestId, status: "PENDING" },
        data: { status: "APPROVED", reviewedById: admin.id, reviewedAt: now },
      });
      if (moved.count === 0) throw new Error("REVIEW_RACE");

      if (req.type === "DELETE") {
        await applyApprovedDelete(tx, svc, { memo: "관리자 삭제 승인" });
      } else {
        await applyApprovedEdit(
          tx,
          svc,
          (req.proposedChanges ?? {}) as ProposedChanges,
          { ledgerMemoPrefix: "수정 승인" },
        );
      }
    });
  } catch (error) {
    return mapServiceError(error, "reviewEditRequest:approve");
  }
  revalidateAfterChange(req.expense.category);
  return { ok: true, message: "요청을 승인하고 반영했습니다." };
}

// ─── 관리자 직접 삭제 (AC5) ────────────────────────────────────────────────
const AdminDeleteInput = z.object({
  expenseId: z.string().trim().min(1, "내역 식별자가 필요합니다."),
});

export async function adminDeleteExpense(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  await requireRole("ADMIN");

  const parsed = AdminDeleteInput.safeParse({
    expenseId: formData.get("expenseId") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { expenseId } = parsed.data;

  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: EXPENSE_SELECT,
  });
  if (!expense) {
    return { ok: false, message: "원 내역을 찾을 수 없습니다." };
  }
  if (expense.status !== "ACTIVE") {
    return { ok: false, message: "이미 환불·삭제된 내역입니다." };
  }

  // 마감 월 차단 (Story 5.3) — 원 내역의 월이 CLOSED 면 관리자 직접 삭제 불가.
  try {
    await assertMonthOpen(expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  const svc = toServiceExpense(expense);
  try {
    await prisma.$transaction(async (tx) => {
      await applyApprovedDelete(tx, svc, { memo: "관리자 직접 삭제" });
    });
  } catch (error) {
    return mapServiceError(error, "adminDeleteExpense");
  }
  revalidateAfterChange(expense.category);
  return { ok: true, message: "내역을 삭제하고 잔액·예산을 복원했습니다." };
}

// ─── 관리자 직접 수정 (AC5) ────────────────────────────────────────────────
const AdminEditInput = z.object({
  expenseId: z.string().trim().min(1, "내역 식별자가 필요합니다."),
});

export async function adminEditExpense(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  await requireRole("ADMIN");

  const parsed = AdminEditInput.safeParse({
    expenseId: formData.get("expenseId") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { expenseId } = parsed.data;

  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: EXPENSE_SELECT,
  });
  if (!expense) {
    return { ok: false, message: "원 내역을 찾을 수 없습니다." };
  }
  if (expense.status !== "ACTIVE") {
    return { ok: false, message: "이미 환불·삭제된 내역입니다." };
  }

  // 마감 월 차단 (Story 5.3) — 원 내역의 월이 CLOSED 면 관리자 직접 수정 불가.
  try {
    await assertMonthOpen(expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  const proposed = buildProposed(formData);
  const svc = toServiceExpense(expense);
  try {
    await prisma.$transaction(async (tx) => {
      await applyApprovedEdit(tx, svc, proposed, {
        ledgerMemoPrefix: "관리자 직접 수정",
      });
    });
  } catch (error) {
    return mapServiceError(error, "adminEditExpense");
  }
  revalidateAfterChange(expense.category);
  return { ok: true, message: "내역을 수정하고 잔액·예산을 재계산했습니다." };
}
