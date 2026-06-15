import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";
import { computeCommonBudgetBalance } from "@/lib/domain/common-budget";

// Story 5.1 수정·삭제 요청·승인 — 실 PostgreSQL(welfare_test) 통합.
// 외부 의존만 mock 하고 실제 DB 트랜잭션·재계산을 검증한다(3.2.1 통합 인프라).
//  - next/cache: revalidatePath 가 Next 런타임 밖에서 throw 하지 않게.
//  - @/lib/auth: requireUser(직원 요청)·requireRole(관리자 검토·직접) 주입.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
}));

import { requireUser, requireRole } from "@/lib/auth";
import {
  requestExpenseEdit,
  requestExpenseDelete,
} from "@/app/(shared)/edit-requests/actions";
import {
  reviewEditRequest,
  adminDeleteExpense,
  adminEditExpense,
} from "@/app/(admin)/admin/edit-requests/actions";

const requireUserMock = requireUser as unknown as Mock;
const requireRoleMock = requireRole as unknown as Mock;

const YEAR_MONTH = toYearMonthKst(new Date());
const PAID_AT = new Date(`${YEAR_MONTH}-15T00:00:00+09:00`);

function asEmployee(id: string) {
  requireUserMock.mockResolvedValue({ id, role: "EMPLOYEE" });
}
function asAdmin(id: string) {
  requireRoleMock.mockResolvedValue({ id, name: "관리자", role: "ADMIN" });
}

async function createAdmin() {
  return prisma.user.create({
    data: {
      email: "admin@decasight.com",
      name: "관리자",
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
      role: "ADMIN",
    },
  });
}

// ACTIVE 직원 + 당월 GRANT(기본 20,000) → 현재 달 가용 잔액 = grant.
async function createEmployee(i: number, grant = 20000) {
  const user = await prisma.user.create({
    data: {
      email: `u${i}@decasight.com`,
      name: `직원${i}`,
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
    },
  });
  await prisma.personalLedger.create({
    data: { userId: user.id, yearMonth: YEAR_MONTH, type: "GRANT", amount: grant },
  });
  return user;
}

// 개인 간식비 ACTIVE 1건 + SPEND(−amount).
async function seedPersonalExpense(userId: string, amount: number) {
  const expense = await prisma.expense.create({
    data: {
      payerId: userId,
      category: "PERSONAL_SNACK",
      amount,
      paidAt: PAID_AT,
      merchant: "테스트매장",
      yearMonth: YEAR_MONTH,
      status: "ACTIVE",
    },
  });
  await prisma.personalLedger.create({
    data: {
      userId,
      yearMonth: YEAR_MONTH,
      type: "SPEND",
      amount: -amount,
      relatedExpenseId: expense.id,
    },
  });
  return expense;
}

// 회식비 ACTIVE 1건 + 카테고리 GRANT + SPEND(−amount).
async function seedTeamExpense(payerId: string, amount: number, grant = 100000) {
  await prisma.commonBudgetLedger.create({
    data: {
      category: "TEAM_DINNER",
      yearMonth: YEAR_MONTH,
      type: "GRANT",
      amount: grant,
      headcountAtGrant: 5,
    },
  });
  const expense = await prisma.expense.create({
    data: {
      payerId,
      category: "TEAM_DINNER",
      amount,
      paidAt: PAID_AT,
      merchant: "고깃집",
      dinnerRound: "6월 제1회",
      yearMonth: YEAR_MONTH,
      status: "ACTIVE",
    },
  });
  await prisma.commonBudgetLedger.create({
    data: {
      category: "TEAM_DINNER",
      yearMonth: YEAR_MONTH,
      type: "SPEND",
      amount: -amount,
      relatedExpenseId: expense.id,
    },
  });
  return expense;
}

async function personalBalance(userId: string) {
  const rows = await prisma.personalLedger.findMany({
    where: { userId, yearMonth: YEAR_MONTH },
    select: { type: true, amount: true },
  });
  return computePersonalBalance(rows).balanceKrw;
}

async function commonBalance(category: "TEAM_DINNER" | "COMMON_WELFARE") {
  const rows = await prisma.commonBudgetLedger.findMany({
    where: { category, yearMonth: YEAR_MONTH },
    select: { amount: true },
  });
  return computeCommonBudgetBalance(rows).balanceKrw;
}

function fdEdit(
  expenseId: string,
  reason: string,
  changes: Record<string, string> = {},
) {
  const fd = new FormData();
  fd.set("expenseId", expenseId);
  fd.set("reason", reason);
  for (const [k, v] of Object.entries(changes)) fd.set(k, v);
  return fd;
}
function fdDelete(expenseId: string, reason: string) {
  const fd = new FormData();
  fd.set("expenseId", expenseId);
  fd.set("reason", reason);
  return fd;
}
function fdReview(requestId: string, decision: "APPROVE" | "REJECT") {
  const fd = new FormData();
  fd.set("requestId", requestId);
  fd.set("decision", decision);
  return fd;
}
function fdAdminDelete(expenseId: string) {
  const fd = new FormData();
  fd.set("expenseId", expenseId);
  return fd;
}
function fdAdminEdit(expenseId: string, changes: Record<string, string>) {
  const fd = new FormData();
  fd.set("expenseId", expenseId);
  for (const [k, v] of Object.entries(changes)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  requireUserMock.mockReset();
  requireRoleMock.mockReset();
});

describe("Story 5.1 통합 — 수정·삭제 요청·승인·재계산 (실 PostgreSQL)", () => {
  it("① 개인 삭제 승인 → VOID + REFUND(+전액) · 잔액 복원", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1); // GRANT 20000
    const expense = await seedPersonalExpense(emp.id, 5000);
    expect(await personalBalance(emp.id)).toBe(15000);

    asEmployee(emp.id);
    expect((await requestExpenseDelete({ ok: false }, fdDelete(expense.id, "중복 등록"))).ok).toBe(true);

    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });
    asAdmin(admin.id);
    expect((await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"))).ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.status).toBe("VOID");
    expect(
      await prisma.personalLedger.count({
        where: { relatedExpenseId: expense.id, type: "REFUND" },
      }),
    ).toBe(1);
    expect(await personalBalance(emp.id)).toBe(20000); // 결제 전 복원
    // 요청 상태·검토자 기록.
    const after = await prisma.editRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(after.status).toBe("APPROVED");
    expect(after.reviewedById).toBe(admin.id);
  });

  it("② 개인 금액 인상 수정 승인 → REFUND(+old)·SPEND(−new) · 잔액 차감 정확", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1); // 20000
    const expense = await seedPersonalExpense(emp.id, 5000); // 잔액 15000

    asEmployee(emp.id);
    expect(
      (await requestExpenseEdit({ ok: false }, fdEdit(expense.id, "금액 정정", { amount: "8000" }))).ok,
    ).toBe(true);

    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });
    asAdmin(admin.id);
    expect((await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"))).ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.status).toBe("ACTIVE");
    expect(e.amount).toBe(8000);
    // 15000 + 5000(REFUND) − 8000(SPEND) = 12000
    expect(await personalBalance(emp.id)).toBe(12000);
  });

  it("③ 개인 금액 인상이 잔액 초과 → 승인 차단(INSUFFICIENT) · 무변동·요청 PENDING 유지", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1); // 20000
    const expense = await seedPersonalExpense(emp.id, 5000); // 잔액 15000

    asEmployee(emp.id);
    // 30000 으로 인상(증가 25000) → 15000 − 25000 = −10000 < 0
    expect(
      (await requestExpenseEdit({ ok: false }, fdEdit(expense.id, "대폭 인상", { amount: "30000" }))).ok,
    ).toBe(true);

    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });
    asAdmin(admin.id);
    const res = await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"));
    expect(res.ok).toBe(false);

    // 롤백 — 내역·잔액 무변동, 요청은 PENDING 유지.
    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.amount).toBe(5000);
    expect(await personalBalance(emp.id)).toBe(15000);
    const after = await prisma.editRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(after.status).toBe("PENDING");
    expect(
      await prisma.personalLedger.count({ where: { relatedExpenseId: expense.id, type: "REFUND" } }),
    ).toBe(0);
  });

  it("④ 공동(회식) 삭제 승인 → REFUND(+전액) · 예산 복원", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedTeamExpense(emp.id, 30000, 100000);
    expect(await commonBalance("TEAM_DINNER")).toBe(70000); // 100000 − 30000

    asEmployee(emp.id);
    expect((await requestExpenseDelete({ ok: false }, fdDelete(expense.id, "취소된 회식"))).ok).toBe(true);

    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });
    asAdmin(admin.id);
    expect((await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"))).ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.status).toBe("VOID");
    expect(await commonBalance("TEAM_DINNER")).toBe(100000); // 복원
    expect(
      await prisma.commonBudgetLedger.count({
        where: { relatedExpenseId: expense.id, type: "REFUND" },
      }),
    ).toBe(1);
  });

  it("⑤ 반려 → 원장·내역 무변동 · 상태 REJECTED", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    const before = await personalBalance(emp.id);

    asEmployee(emp.id);
    expect(
      (await requestExpenseEdit({ ok: false }, fdEdit(expense.id, "금액 정정", { amount: "8000" }))).ok,
    ).toBe(true);

    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });
    asAdmin(admin.id);
    expect((await reviewEditRequest({ ok: false }, fdReview(req.id, "REJECT"))).ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.amount).toBe(5000); // 무변동
    expect(await personalBalance(emp.id)).toBe(before);
    const after = await prisma.editRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(after.status).toBe("REJECTED");
    expect(after.reviewedById).toBe(admin.id);
    expect(
      await prisma.personalLedger.count({
        where: { relatedExpenseId: expense.id, type: { in: ["REFUND", "SPEND"] } },
      }),
    ).toBe(1); // 최초 SPEND 1행만(추가 없음)
  });

  it("⑥ 중복 PENDING 요청 차단", async () => {
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);

    asEmployee(emp.id);
    expect((await requestExpenseDelete({ ok: false }, fdDelete(expense.id, "1차"))).ok).toBe(true);
    // 동일 내역 두 번째 요청(수정) → 차단.
    const res = await requestExpenseEdit({ ok: false }, fdEdit(expense.id, "2차", { amount: "8000" }));
    expect(res.ok).toBe(false);
    expect(await prisma.editRequest.count({ where: { expenseId: expense.id } })).toBe(1);
  });

  it("⑦ 이미 처리된 요청 재승인 차단(race)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);

    asEmployee(emp.id);
    expect((await requestExpenseDelete({ ok: false }, fdDelete(expense.id, "삭제"))).ok).toBe(true);
    const req = await prisma.editRequest.findFirstOrThrow({ where: { expenseId: expense.id } });

    asAdmin(admin.id);
    expect((await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"))).ok).toBe(true);
    // 재승인 시도 → canAdminReview 차단.
    const res = await reviewEditRequest({ ok: false }, fdReview(req.id, "APPROVE"));
    expect(res.ok).toBe(false);
    // 중복 REFUND 없음.
    expect(
      await prisma.personalLedger.count({ where: { relatedExpenseId: expense.id, type: "REFUND" } }),
    ).toBe(1);
  });

  it("⑧ 관리자 직접 삭제 → 요청 없이 즉시 VOID·복원", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    expect(await personalBalance(emp.id)).toBe(15000);

    asAdmin(admin.id);
    expect((await adminDeleteExpense({ ok: false }, fdAdminDelete(expense.id))).ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.status).toBe("VOID");
    expect(await personalBalance(emp.id)).toBe(20000);
    // EditRequest 미생성(요청 경유 아님).
    expect(await prisma.editRequest.count()).toBe(0);
  });

  it("⑨ 관리자 직접 수정(금액 인하) → 즉시 반영·잔액 증가", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000); // 잔액 15000

    asAdmin(admin.id);
    const res = await adminEditExpense({ ok: false }, fdAdminEdit(expense.id, { amount: "3000" }));
    expect(res.ok).toBe(true);

    const e = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(e.amount).toBe(3000);
    // 15000 + 5000 − 3000 = 17000
    expect(await personalBalance(emp.id)).toBe(17000);
    expect(await prisma.editRequest.count()).toBe(0);
  });

  it("⑩ 타인 내역 요청 차단(본인 격리)", async () => {
    const emp = await createEmployee(1);
    const other = await createEmployee(2);
    const expense = await seedPersonalExpense(other.id, 5000);

    asEmployee(emp.id); // emp 가 other 의 내역을 요청 시도
    const res = await requestExpenseDelete({ ok: false }, fdDelete(expense.id, "남의 것"));
    expect(res.ok).toBe(false);
    expect(await prisma.editRequest.count()).toBe(0);
  });
});
