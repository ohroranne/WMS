"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { assertMonthOpen } from "@/lib/services/monthly-close-service";
import { toYmdKst } from "@/lib/domain/expense";
import {
  canEmployeeRequest,
  validateProposedChanges,
  type ExpenseCategoryValue,
  type ProposedChanges,
} from "@/lib/domain/edit-request";

// ─── Story 5.1: 직원 수정·삭제 요청 액션 (AC1·AC2 · FR16) ──────────────────
// 직원은 본인 ACTIVE 내역의 수정·삭제를 **사유와 함께 요청**만 한다(직접 변경 불가 — AC2는
// "그런 액션·UI 를 만들지 않음"으로 보장). 실제 반영·재계산은 관리자 승인 시점(Task 5).
// 모든 액션 첫 줄 requireUser + 본인 검사. 입력은 Zod·도메인으로 서버 경계 재검증.

export type EditRequestState = { ok: boolean; message?: string };

// 사유(필수, AC1)·식별자 공통 검증.
const RequestBase = z.object({
  expenseId: z.string().trim().min(1, "원 내역 식별자가 필요합니다."),
  reason: z
    .string()
    .trim()
    .min(1, "사유를 입력해 주세요.")
    .max(500, "사유는 500자 이내로 입력해 주세요."),
});

// 원 내역 조회 시 공통 select — 도메인 스냅샷 구성에 필요한 필드.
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

// 카테고리별 사용 내역 목록 경로(요청 후 revalidate 대상).
function listPathFor(category: ExpenseCategoryValue): string {
  if (category === "PERSONAL_SNACK") return "/expenses/personal";
  if (category === "TEAM_DINNER") return "/expenses/team-dinner";
  return "/expenses/common-welfare";
}

// 폼에 렌더된 필드만 proposed 로 수집한다(form 이 보낸 키 = 그 카테고리의 수정 대상 필드).
// 값 검증(정수·교차월·길이·실변경)은 validateProposedChanges 가 담당.
function buildProposed(formData: FormData): ProposedChanges {
  const proposed: ProposedChanges = {};
  const get = (k: string): string | null => {
    const v = formData.get(k);
    return typeof v === "string" ? v : null;
  };

  const amountRaw = get("amount");
  if (amountRaw !== null) {
    const t = amountRaw.trim();
    // 숫자 형식이 아니면 NaN → validateProposedChanges 가 "정수만" 으로 거부.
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

// 동일 내역에 이미 검토 대기(PENDING) 요청이 있으면 중복 차단(관리자 처리 후 재요청).
async function hasPendingRequest(expenseId: string): Promise<boolean> {
  const dup = await prisma.editRequest.findFirst({
    where: { expenseId, status: "PENDING" },
    select: { id: true },
  });
  return dup !== null;
}

// ─── 수정 요청 ────────────────────────────────────────────────────────────
export async function requestExpenseEdit(
  _prev: EditRequestState,
  formData: FormData,
): Promise<EditRequestState> {
  // 1) 권한 가드.
  const user = await requireUser();

  // 2) 사유·식별자 검증.
  const parsed = RequestBase.safeParse({
    expenseId: formData.get("expenseId") ?? "",
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { expenseId, reason } = parsed.data;

  // 3) 원 내역 조회.
  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: EXPENSE_SELECT,
  });
  if (!expense) {
    return { ok: false, message: "원 내역을 찾을 수 없습니다." };
  }

  // 4) 본인·ACTIVE 가드(AC2 본인 격리).
  const guard = canEmployeeRequest(
    { payerId: expense.payerId, status: expense.status },
    user.id,
  );
  if (!guard.ok) {
    return { ok: false, message: guard.reason };
  }

  // 5) 마감 월 차단 (Story 5.3) — 원 내역의 월이 CLOSED 면 수정 요청 불가.
  try {
    await assertMonthOpen(expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 6) 변경 제안 수집·검증(금액 정수·교차월 차단·실변경 1개 이상).
  const proposed = buildProposed(formData);
  const v = validateProposedChanges(
    {
      category: expense.category,
      amount: expense.amount,
      merchant: expense.merchant,
      items: expense.items,
      memo: expense.memo,
      dinnerRound: expense.dinnerRound,
      paidAtYmd: toYmdKst(expense.paidAt),
      yearMonth: expense.yearMonth,
    },
    proposed,
  );
  if (!v.ok) {
    return { ok: false, message: v.errors[0] ?? "수정 내용을 확인해 주세요." };
  }

  // 7) 중복 PENDING 차단.
  if (await hasPendingRequest(expenseId)) {
    return {
      ok: false,
      message:
        "이미 검토 중인 수정·삭제 요청이 있습니다. 관리자 처리 후 다시 시도해 주세요.",
    };
  }

  // 8) 요청 생성(EDIT — proposedChanges JSON).
  try {
    await prisma.editRequest.create({
      data: {
        expenseId,
        requesterId: user.id,
        type: "EDIT",
        reason,
        proposedChanges: proposed as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    console.error("[requestExpenseEdit] 생성 실패:", error);
    return {
      ok: false,
      message: "요청 접수에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }

  revalidatePath(listPathFor(expense.category));
  revalidatePath("/admin/edit-requests");
  return {
    ok: true,
    message: "수정 요청이 접수되었습니다. 관리자 승인 후 반영됩니다.",
  };
}

// ─── 삭제 요청 ────────────────────────────────────────────────────────────
export async function requestExpenseDelete(
  _prev: EditRequestState,
  formData: FormData,
): Promise<EditRequestState> {
  // 1) 권한 가드.
  const user = await requireUser();

  // 2) 사유·식별자 검증.
  const parsed = RequestBase.safeParse({
    expenseId: formData.get("expenseId") ?? "",
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { expenseId, reason } = parsed.data;

  // 3) 원 내역 조회.
  const expense = await prisma.expense.findUnique({
    where: { id: expenseId },
    select: { id: true, payerId: true, status: true, category: true, yearMonth: true },
  });
  if (!expense) {
    return { ok: false, message: "원 내역을 찾을 수 없습니다." };
  }

  // 4) 본인·ACTIVE 가드.
  const guard = canEmployeeRequest(
    { payerId: expense.payerId, status: expense.status },
    user.id,
  );
  if (!guard.ok) {
    return { ok: false, message: guard.reason };
  }

  // 5) 마감 월 차단 (Story 5.3) — 원 내역의 월이 CLOSED 면 삭제 요청 불가.
  try {
    await assertMonthOpen(expense.yearMonth);
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    throw e;
  }

  // 6) 중복 PENDING 차단.
  if (await hasPendingRequest(expenseId)) {
    return {
      ok: false,
      message:
        "이미 검토 중인 수정·삭제 요청이 있습니다. 관리자 처리 후 다시 시도해 주세요.",
    };
  }

  // 7) 요청 생성(DELETE — proposedChanges 없음).
  try {
    await prisma.editRequest.create({
      data: {
        expenseId,
        requesterId: user.id,
        type: "DELETE",
        reason,
      },
    });
  } catch (error) {
    console.error("[requestExpenseDelete] 생성 실패:", error);
    return {
      ok: false,
      message: "요청 접수에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }

  revalidatePath(listPathFor(expense.category));
  revalidatePath("/admin/edit-requests");
  return {
    ok: true,
    message: "삭제 요청이 접수되었습니다. 관리자 승인 후 반영됩니다.",
  };
}
