import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

// Story 4.4 반품 — 외부 의존만 mock 하고 실제 DB 트랜잭션을 검증한다(3.2.1 통합 인프라).
// - next/cache: revalidatePath 가 Next 런타임 밖에서 throw 하지 않게.
// - @/lib/auth: requireUser(직원 요청)·requireRole(관리자 확정·반려) 양쪽 주입.
// - @/lib/files: saveImage 만 디스크 IO 우회(가짜 StoredFile 반환).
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
import { requestPurchaseReturn } from "@/app/(employee)/purchases/actions";
import {
  finalizePurchaseReturn,
  rejectPurchaseReturn,
} from "@/app/(admin)/admin/purchase-returns/actions";

const requireUserMock = requireUser as unknown as Mock;
const requireRoleMock = requireRole as unknown as Mock;
const saveImageMock = saveImage as unknown as Mock;

const YEAR_MONTH = toYearMonthKst(new Date());

// "2026-06" 기준 delta 개월 이동한 월 문자열(과거 결제 월 시드용).
function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const PAST_MONTH = shiftYearMonth(YEAR_MONTH, -1);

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

// ACTIVE 직원 1명 + 당월 GRANT(기본 20,000) → 현재(열린) 달 가용 잔액 = grant.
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

// 결제완료/수령확인 상태 + 원 SPEND(지정 월) 1행을 직접 시드한다.
// 4.2 payPurchaseBatch 의 결과 상태를 모사 — 반품의 단일 진실인 SPEND(relatedRequestId)만 둔다.
async function seedPaidRequest(opts: {
  requester: { id: string };
  spent: number;
  spendYearMonth: string;
  status: "PURCHASED" | "RECEIVED";
}) {
  const pr = await prisma.purchaseRequest.create({
    data: {
      requesterId: opts.requester.id,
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
      userId: opts.requester.id,
      yearMonth: opts.spendYearMonth,
      type: "SPEND",
      amount: -opts.spent,
      relatedRequestId: pr.id,
      memo: "테스트 결제",
    },
  });
  return pr.id;
}

function buildReturnRequestFd(
  requestId: string,
  reason: string,
  photoCount = 0,
) {
  const fd = new FormData();
  fd.set("requestId", requestId);
  fd.set("reason", reason);
  for (let i = 0; i < photoCount; i++) {
    fd.append(
      "returnPhoto",
      new File([new Uint8Array([1, 2, 3])], `return${i}.jpg`, {
        type: "image/jpeg",
      }),
    );
  }
  return fd;
}

function buildFinalizeFd(requestId: string, reason?: string, photoCount = 0) {
  const fd = new FormData();
  fd.set("requestId", requestId);
  if (reason != null) fd.set("reason", reason);
  for (let i = 0; i < photoCount; i++) {
    fd.append(
      "returnPhoto",
      new File([new Uint8Array([1, 2, 3])], `return${i}.jpg`, {
        type: "image/jpeg",
      }),
    );
  }
  return fd;
}

function buildRejectFd(requestId: string, reason?: string) {
  const fd = new FormData();
  fd.set("requestId", requestId);
  if (reason != null) fd.set("reason", reason);
  return fd;
}

async function ledgerBalance(userId: string, yearMonth = YEAR_MONTH) {
  const rows = await prisma.personalLedger.findMany({
    where: { userId, yearMonth },
    select: { type: true, amount: true },
  });
  return computePersonalBalance(rows).balanceKrw;
}

function asEmployee(id: string) {
  requireUserMock.mockResolvedValue({ id, role: "EMPLOYEE" });
}
function asAdmin(id: string) {
  requireRoleMock.mockResolvedValue({ id, role: "ADMIN" });
}

beforeEach(() => {
  let n = 0;
  saveImageMock.mockImplementation(async () => {
    n += 1;
    return {
      filePath: `${YEAR_MONTH}/fake-return-${n}.jpg`,
      originalName: `return${n}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 3,
    };
  });
});

describe("Story 4.4 통합 — 반품 요청·확정(교차월)·반려·권한·race (실 PostgreSQL)", () => {
  it("케이스 1 (신청자 요청·경로 A): RETURN_REQUESTED·사유·요청시각·RETURN 1행·잔액 무변동", async () => {
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });
    const before = await ledgerBalance(emp.id);

    asEmployee(emp.id);
    const res = await requestPurchaseReturn(
      { ok: false },
      buildReturnRequestFd(reqId, "불량", 1),
    );
    expect(res.ok).toBe(true);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("RETURN_REQUESTED");
    expect(r.returnReason).toBe("불량");
    expect(r.returnRequestedAt).not.toBeNull();
    expect(
      await prisma.attachment.count({ where: { requestId: reqId, type: "RETURN" } }),
    ).toBe(1);
    // 잔액 무변동(원장 미기록).
    expect(await ledgerBalance(emp.id)).toBe(before);
  });

  it("케이스 2 (사유 누락): ok=false·상태 무변동·RETURN 0행", async () => {
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });

    asEmployee(emp.id);
    const res = await requestPurchaseReturn(
      { ok: false },
      buildReturnRequestFd(reqId, "", 1),
    );
    expect(res.ok).toBe(false);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("PURCHASED");
    expect(
      await prisma.attachment.count({ where: { requestId: reqId, type: "RETURN" } }),
    ).toBe(0);
  });

  it("케이스 3 (타인 신청): ok=false·전이 없음", async () => {
    const emp = await createEmployee(1);
    const other = await createEmployee(2);
    const othersReq = await seedPaidRequest({
      requester: other,
      spent: 3000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });

    asEmployee(emp.id); // emp 가 other 의 신청을 반품 요청 시도
    const res = await requestPurchaseReturn(
      { ok: false },
      buildReturnRequestFd(othersReq, "불량", 0),
    );
    expect(res.ok).toBe(false);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: othersReq } });
    expect(r.status).toBe("PURCHASED");
  });

  it("케이스 4 (확정·같은 달, 경로 A): RETURNED·REFUND(+전액)·EXPIRE 0행·잔액 복원", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1); // 당월 GRANT 20000
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });
    expect(await ledgerBalance(emp.id)).toBe(15000); // 20000 − 5000

    // 경로 A: 직원 요청 후 관리자 확정(사유는 기존 returnReason 재사용).
    asEmployee(emp.id);
    expect(
      (await requestPurchaseReturn({ ok: false }, buildReturnRequestFd(reqId, "불량"))).ok,
    ).toBe(true);

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn({ ok: false }, buildFinalizeFd(reqId));
    expect(res.ok).toBe(true);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("RETURNED");
    expect(r.returnedAt).not.toBeNull();

    const refunds = await prisma.personalLedger.findMany({
      where: { relatedRequestId: reqId, type: "REFUND" },
    });
    expect(refunds).toHaveLength(1);
    expect(refunds[0].amount).toBe(5000);
    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: "EXPIRE" } }),
    ).toBe(0);
    expect(await ledgerBalance(emp.id)).toBe(20000); // 결제 전 수준 복원
  });

  it("케이스 5 (확정·교차월 한도 내, 경로 B): REFUND(+전액)·EXPIRE 0행·잔액 += 전액", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1); // 당월 잔액 20000
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: PAST_MONTH, // 과거 달 결제
      status: "PURCHASED",
    });
    expect(await ledgerBalance(emp.id)).toBe(20000); // 당월엔 SPEND 없음

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn(
      { ok: false },
      buildFinalizeFd(reqId, "관리자 확인 반품"),
    );
    expect(res.ok).toBe(true);

    const refunds = await prisma.personalLedger.findMany({
      where: { relatedRequestId: reqId, type: "REFUND", yearMonth: YEAR_MONTH },
    });
    expect(refunds).toHaveLength(1);
    expect(refunds[0].amount).toBe(5000);
    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: "EXPIRE" } }),
    ).toBe(0);
    expect(await ledgerBalance(emp.id)).toBe(25000); // 20000 + 5000
  });

  it("케이스 6 (확정·교차월 한도 초과, 경로 B): REFUND(+5000)·EXPIRE(−3000)·잔액 40000", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1, 38000); // 당월 잔액 38000
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: PAST_MONTH,
      status: "PURCHASED",
    });

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn(
      { ok: false },
      buildFinalizeFd(reqId, "관리자 확인 반품"),
    );
    expect(res.ok).toBe(true);

    const refund = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "REFUND" },
    });
    const expire = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "EXPIRE" },
    });
    expect(refund.amount).toBe(5000); // 원 결제 전액
    expect(expire.amount).toBe(-3000); // 한도 초과분만
    expect(await ledgerBalance(emp.id)).toBe(40000); // 38000 + 5000 − 3000
  });

  it("케이스 6b (확정·교차월 잔여 한도 0): REFUND(+5000)·EXPIRE(−5000)·잔액 무변동(이중차감 가드)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1, 40000); // 당월 잔액 40000(한도 가득)
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: PAST_MONTH,
      status: "PURCHASED",
    });

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn(
      { ok: false },
      buildFinalizeFd(reqId, "관리자 확인 반품"),
    );
    expect(res.ok).toBe(true);

    const refund = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "REFUND" },
    });
    const expire = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "EXPIRE" },
    });
    expect(refund.amount).toBe(5000);
    expect(expire.amount).toBe(-5000);
    expect(await ledgerBalance(emp.id)).toBe(40000); // 순증가 0 — 기존 잔액 미손실
  });

  it("케이스 7 (관리자 단독·경로 B·RECEIVED): RETURNED·REFUND 기록", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "RECEIVED", // 요청 없이 수령확인 상태
    });

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn(
      { ok: false },
      buildFinalizeFd(reqId, "관리자 확인 반품"),
    );
    expect(res.ok).toBe(true);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("RETURNED");
    expect(r.returnReason).toBe("관리자 확인 반품");
    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: "REFUND" } }),
    ).toBe(1);
  });

  it("케이스 8 (단독 사유 누락): 기존 returnReason 없음 + reason 없음 → ok=false", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });

    asAdmin(admin.id);
    const res = await finalizePurchaseReturn({ ok: false }, buildFinalizeFd(reqId));
    expect(res.ok).toBe(false);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("PURCHASED"); // 무변동
    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: "REFUND" } }),
    ).toBe(0);
  });

  it("케이스 9 (반려·경로 A·RECEIVED 원복): RECEIVED·returnRequestedAt null·원장 0행", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "RECEIVED", // 요청 전 수령확인(receivedAt 채워짐)
    });
    const before = await ledgerBalance(emp.id);

    asEmployee(emp.id);
    expect(
      (await requestPurchaseReturn({ ok: false }, buildReturnRequestFd(reqId, "불량"))).ok,
    ).toBe(true);

    asAdmin(admin.id);
    const res = await rejectPurchaseReturn({ ok: false }, buildRejectFd(reqId, "반려 사유"));
    expect(res.ok).toBe(true);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("RECEIVED"); // receivedAt != null → RECEIVED 복귀
    expect(r.returnRequestedAt).toBeNull();
    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: { in: ["REFUND", "EXPIRE"] } } }),
    ).toBe(0);
    expect(await ledgerBalance(emp.id)).toBe(before);
  });

  it("케이스 9b (반려·경로 A·PURCHASED 원복): PURCHASED·returnRequestedAt null·원장 0행", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED", // 요청 전 결제완료(receivedAt null)
    });

    asEmployee(emp.id);
    expect(
      (await requestPurchaseReturn({ ok: false }, buildReturnRequestFd(reqId, "불량"))).ok,
    ).toBe(true);

    asAdmin(admin.id);
    const res = await rejectPurchaseReturn({ ok: false }, buildRejectFd(reqId));
    expect(res.ok).toBe(true);

    const r = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(r.status).toBe("PURCHASED"); // receivedAt null → PURCHASED 복귀
    expect(r.returnRequestedAt).toBeNull();
  });

  it("케이스 10 (race·재확정 차단): 이미 RETURNED 건 → ok=false·중복 REFUND 없음", async () => {
    const admin = await createAdmin();
    const emp = await createEmployee(1);
    const reqId = await seedPaidRequest({
      requester: emp,
      spent: 5000,
      spendYearMonth: YEAR_MONTH,
      status: "PURCHASED",
    });

    asAdmin(admin.id);
    expect(
      (await finalizePurchaseReturn({ ok: false }, buildFinalizeFd(reqId, "1차 확정"))).ok,
    ).toBe(true);

    // 재확정 시도 — count===0 → ok false.
    const res = await finalizePurchaseReturn({ ok: false }, buildFinalizeFd(reqId, "2차 확정"));
    expect(res.ok).toBe(false);

    expect(
      await prisma.personalLedger.count({ where: { relatedRequestId: reqId, type: "REFUND" } }),
    ).toBe(1); // 중복 REFUND 없음
  });
});
