import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import { AppError } from "@/lib/errors";

// Story 5.3 월 마감 — 외부 의존만 mock 하고 실제 DB·가드를 검증한다(3.2.1 통합 인프라).
//  - next/cache: revalidatePath 가 Next 런타임 밖에서 throw 하지 않게.
//  - @/lib/auth: requireUser(직원)·requireRole(관리자) 주입.
//  - @/lib/files: saveImage 만 디스크 IO 우회(가짜 StoredFile 반환).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
}));
vi.mock("@/lib/files", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/files")>();
  return { ...actual, saveImage: vi.fn() };
});

import { requireUser, requireRole } from "@/lib/auth";
import { saveImage } from "@/lib/files";
import {
  assertMonthOpen,
  isMonthClosed,
  closeMonth,
  reopenMonth,
  getMonthlyCloseStatus,
} from "@/lib/services/monthly-close-service";
import {
  createPersonalExpense,
  registerPersonalRefund,
} from "@/app/(employee)/expenses/personal/actions";
import { createTeamDinnerExpense } from "@/app/(shared)/expenses/team-dinner/actions";
import { createCommonWelfareExpense } from "@/app/(shared)/expenses/common-welfare/actions";
import {
  requestExpenseEdit,
  requestExpenseDelete,
} from "@/app/(shared)/edit-requests/actions";
import {
  reviewEditRequest,
  adminEditExpense,
  adminDeleteExpense,
} from "@/app/(admin)/admin/edit-requests/actions";
import {
  createPurchaseRequest,
  confirmPurchaseReceipt,
} from "@/app/(employee)/purchases/actions";
import { payPurchaseBatch } from "@/app/(admin)/admin/purchase-batches/actions";
import { finalizePurchaseReturn } from "@/app/(admin)/admin/purchase-returns/actions";

const requireUserMock = requireUser as unknown as Mock;
const requireRoleMock = requireRole as unknown as Mock;
const saveImageMock = saveImage as unknown as Mock;

const YEAR_MONTH = toYearMonthKst(new Date());
// 결제 일자는 그 달 1일 — 항상 오늘 KST 이하라 등록 액션의 미래 차단을 통과한다.
const PAID_AT_YMD = `${YEAR_MONTH}-01`;

function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const PAST_MONTH = shiftYearMonth(YEAR_MONTH, -1);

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

// ACTIVE 개인 간식비 1건 + SPEND(−amount) — 지정 월.
async function seedPersonalExpense(
  userId: string,
  amount: number,
  yearMonth = YEAR_MONTH,
) {
  const expense = await prisma.expense.create({
    data: {
      payerId: userId,
      category: "PERSONAL_SNACK",
      amount,
      paidAt: new Date(`${yearMonth}-01T00:00:00+09:00`),
      merchant: "테스트매장",
      yearMonth,
      status: "ACTIVE",
    },
  });
  await prisma.personalLedger.create({
    data: {
      userId,
      yearMonth,
      type: "SPEND",
      amount: -amount,
      relatedExpenseId: expense.id,
    },
  });
  return expense;
}

// PURCHASED/RECEIVED 신청 + 원 SPEND(지정 월) — 반품·수령 테스트용(4.4 시드 답습).
async function seedPaidRequest(opts: {
  requesterId: string;
  spent: number;
  spendYearMonth: string;
  status: "PURCHASED" | "RECEIVED";
}) {
  const pr = await prisma.purchaseRequest.create({
    data: {
      requesterId: opts.requesterId,
      itemName: "테스트물품",
      itemUrl: "https://example.com/item",
      quantity: 1,
      estimatedAmount: opts.spent,
      reservedAmount: opts.spent,
      status: opts.status,
      receivedAt: opts.status === "RECEIVED" ? new Date() : null,
    },
  });
  await prisma.personalLedger.create({
    data: {
      userId: opts.requesterId,
      yearMonth: opts.spendYearMonth,
      type: "SPEND",
      amount: -opts.spent,
      relatedRequestId: pr.id,
      memo: "테스트 결제",
    },
  });
  return pr.id;
}

const IMG = () =>
  new File([new Uint8Array([1, 2, 3])], "x.jpg", { type: "image/jpeg" });

function fdPersonal(amount: number, paidAt = PAID_AT_YMD) {
  const fd = new FormData();
  fd.set("amount", String(amount));
  fd.set("paidAt", paidAt);
  fd.set("merchant", "간식가게");
  fd.set("photo", IMG());
  return fd;
}
function fdTeamDinner() {
  const fd = new FormData();
  fd.set("amount", "10000");
  fd.set("paidAt", PAID_AT_YMD);
  fd.set("merchant", "회식집");
  fd.set("dinnerRound", "6월 제1회");
  fd.set("externalAttendees", "홍길동");
  fd.set("photo", IMG());
  return fd;
}
function fdCommonWelfare() {
  const fd = new FormData();
  fd.set("amount", "10000");
  fd.set("paidAt", PAID_AT_YMD);
  fd.set("merchant", "마트");
  fd.set("items", "커피");
  fd.set("photo", IMG());
  return fd;
}
function fdPurchaseRequest() {
  const fd = new FormData();
  fd.set("itemName", "키보드");
  fd.set("itemUrl", "https://example.com/kbd");
  fd.set("quantity", "1");
  fd.set("estimatedAmount", "5000");
  return fd;
}

beforeEach(() => {
  let n = 0;
  saveImageMock.mockImplementation(async () => {
    n += 1;
    return {
      filePath: `${YEAR_MONTH}/fake-${n}.jpg`,
      originalName: `f${n}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 3,
    };
  });
});

describe("Story 5.3 — 마감 서비스(assertMonthOpen·close·reopen·멱등·미존재월)", () => {
  it("미존재월은 OPEN 으로 통과(assertMonthOpen throw 안 함)", async () => {
    expect(await isMonthClosed(YEAR_MONTH)).toBe(false);
    await expect(assertMonthOpen(YEAR_MONTH)).resolves.toBeUndefined();
  });

  it("closeMonth 후 isMonthClosed=true·assertMonthOpen 이 MONTH_CLOSED 로 throw", async () => {
    const admin = await createAdmin();
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    expect(await isMonthClosed(YEAR_MONTH)).toBe(true);
    await expect(assertMonthOpen(YEAR_MONTH)).rejects.toMatchObject({
      code: "MONTH_CLOSED",
    });
    await expect(assertMonthOpen(YEAR_MONTH)).rejects.toBeInstanceOf(AppError);
  });

  it("close 는 멱등 — 두 번 호출해도 행 1개·CLOSED 유지", async () => {
    const admin = await createAdmin();
    await closeMonth(admin.id, YEAR_MONTH, new Date());
    await closeMonth(admin.id, YEAR_MONTH, new Date());
    const rows = await prisma.monthlyClose.findMany({ where: { yearMonth: YEAR_MONTH } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("CLOSED");
  });

  it("reopenMonth 후 다시 OPEN·해제 감사 기록(reopenedById/At)", async () => {
    const admin = await createAdmin();
    await closeMonth(admin.id, YEAR_MONTH, new Date());
    await reopenMonth(admin.id, YEAR_MONTH, new Date());

    expect(await isMonthClosed(YEAR_MONTH)).toBe(false);
    await expect(assertMonthOpen(YEAR_MONTH)).resolves.toBeUndefined();
    const row = await prisma.monthlyClose.findUniqueOrThrow({
      where: { yearMonth: YEAR_MONTH },
    });
    expect(row.status).toBe("OPEN");
    expect(row.reopenedById).toBe(admin.id);
    expect(row.reopenedAt).not.toBeNull();
  });

  it("getMonthlyCloseStatus — 마감자 이름·시각 반환, 미존재월은 null", async () => {
    const admin = await createAdmin();
    expect(await getMonthlyCloseStatus(YEAR_MONTH)).toBeNull();
    await closeMonth(admin.id, YEAR_MONTH, new Date());
    const status = await getMonthlyCloseStatus(YEAR_MONTH);
    expect(status?.status).toBe("CLOSED");
    expect(status?.closedByName).toBe("관리자");
    expect(status?.closedAt).not.toBeNull();
  });
});

describe("Story 5.3 — 마감 후 변경 차단(AC2)", () => {
  it("개인 간식비 등록 차단", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const res = await createPersonalExpense({ ok: false }, fdPersonal(1000));
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });

  it("개인 간식비 환불 등록 차단(원 결제월 기준)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const fd = new FormData();
    fd.set("expenseId", expense.id);
    fd.set("refundAmount", "5000");
    fd.set("refundedAt", PAID_AT_YMD);
    const res = await registerPersonalRefund({ ok: false }, fd);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });

  it("회식비 등록 차단", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const res = await createTeamDinnerExpense({ ok: false }, fdTeamDinner());
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });

  it("공용 복지비 등록 차단", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const res = await createCommonWelfareExpense({ ok: false }, fdCommonWelfare());
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });

  it("직원 수정·삭제 요청 생성 차단", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const editFd = new FormData();
    editFd.set("expenseId", expense.id);
    editFd.set("reason", "오타 수정");
    editFd.set("amount", "4000");
    const editRes = await requestExpenseEdit({ ok: false }, editFd);
    expect(editRes.ok).toBe(false);
    expect(editRes.message).toContain("마감");

    const delFd = new FormData();
    delFd.set("expenseId", expense.id);
    delFd.set("reason", "중복 등록");
    const delRes = await requestExpenseDelete({ ok: false }, delFd);
    expect(delRes.ok).toBe(false);
    expect(delRes.message).toContain("마감");
  });

  it("관리자 요청 승인(반영) 차단 — 반려는 허용", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    const req = await prisma.editRequest.create({
      data: {
        expenseId: expense.id,
        requesterId: emp.id,
        type: "DELETE",
        reason: "삭제 요청",
      },
    });
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asAdmin(admin.id);
    const approveFd = new FormData();
    approveFd.set("requestId", req.id);
    approveFd.set("decision", "APPROVE");
    const approveRes = await reviewEditRequest({ ok: false }, approveFd);
    expect(approveRes.ok).toBe(false);
    expect(approveRes.message).toContain("마감");

    // 반려(REJECT)는 원장·내역 무변동이라 마감 후에도 허용된다.
    const rejectFd = new FormData();
    rejectFd.set("requestId", req.id);
    rejectFd.set("decision", "REJECT");
    const rejectRes = await reviewEditRequest({ ok: false }, rejectFd);
    expect(rejectRes.ok).toBe(true);
  });

  it("관리자 직접 수정·삭제 차단", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const expense = await seedPersonalExpense(emp.id, 5000);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asAdmin(admin.id);
    const editFd = new FormData();
    editFd.set("expenseId", expense.id);
    editFd.set("amount", "4000");
    const editRes = await adminEditExpense({ ok: false }, editFd);
    expect(editRes.ok).toBe(false);
    expect(editRes.message).toContain("마감");

    const delFd = new FormData();
    delFd.set("expenseId", expense.id);
    const delRes = await adminDeleteExpense({ ok: false }, delFd);
    expect(delRes.ok).toBe(false);
    expect(delRes.message).toContain("마감");
  });

  it("온라인 구매 신청 차단(현재 월 예약)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const res = await createPurchaseRequest({ ok: false }, fdPurchaseRequest());
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });

  it("온라인 구매 일괄 결제 차단(현재 월 기록)", async () => {
    const admin = await createAdmin();
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asAdmin(admin.id);
    const fd = new FormData();
    fd.set("items", JSON.stringify([{ requestId: "dummy", actualAmount: 1000 }]));
    fd.append("receipts", IMG());
    const res = await payPurchaseBatch({ ok: false }, fd);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("마감");
  });
});

describe("Story 5.3 — 마감 후 허용(AC3) / 반품 차단(AC4) / 해제(AC6)", () => {
  it("AC3: 마감 후에도 구매 수령 확인(PURCHASED→RECEIVED) 성공", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requesterId: emp.id,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const fd = new FormData();
    fd.set("requestIds", JSON.stringify([reqId]));
    fd.set("acknowledged", "on");
    fd.append("product", IMG());
    const res = await confirmPurchaseReceipt({ ok: false }, fd);
    expect(res.ok).toBe(true);

    const pr = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(pr.status).toBe("RECEIVED");
  });

  it("AC4: 원 결제월 마감 시 반품 확정 차단 → 해제 후 성공", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    // 원 결제는 지난달(PAST_MONTH). 그 달을 마감하면 반품(잔액 복원)이 차단돼야 한다.
    const reqId = await seedPaidRequest({
      requesterId: emp.id,
      spent: 5000,
      spendYearMonth: PAST_MONTH,
      status: "RECEIVED",
    });
    await closeMonth(admin.id, PAST_MONTH, new Date());

    asAdmin(admin.id);
    const fd1 = new FormData();
    fd1.set("requestId", reqId);
    fd1.set("reason", "불량 반품");
    const blocked = await finalizePurchaseReturn({ ok: false }, fd1);
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain("반품할 수 없습니다");

    // 해제 후 동일 반품이 성공(AC6).
    await reopenMonth(admin.id, PAST_MONTH, new Date());
    const fd2 = new FormData();
    fd2.set("requestId", reqId);
    fd2.set("reason", "불량 반품");
    const ok = await finalizePurchaseReturn({ ok: false }, fd2);
    expect(ok.ok).toBe(true);
    const pr = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(pr.status).toBe("RETURNED");
  });

  it("AC6: 해제 후 개인 간식비 등록이 다시 허용", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    await closeMonth(admin.id, YEAR_MONTH, new Date());

    asEmployee(emp.id);
    const blocked = await createPersonalExpense({ ok: false }, fdPersonal(1000));
    expect(blocked.ok).toBe(false);

    await reopenMonth(admin.id, YEAR_MONTH, new Date());
    const ok = await createPersonalExpense({ ok: false }, fdPersonal(1000));
    expect(ok.ok).toBe(true);
  });
});
