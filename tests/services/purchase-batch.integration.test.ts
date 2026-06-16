import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

// 외부 의존만 mock 하고 실제 DB 트랜잭션을 검증한다(Story 3.2.1 통합 인프라).
// - next/cache: Next 런타임 밖에서 revalidatePath 가 throw 하지 않게.
// - @/lib/auth: requireUser(4.1 신청용)·requireRole(4.2 관리자 액션용) 양쪽 주입.
// - @/lib/files: saveImage 만 디스크 IO 우회(MIME/용량 상수·getAbsolutePath 는 실제 유지).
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
  createPurchaseRequest,
  cancelPurchaseRequest,
} from "@/app/(employee)/purchases/actions";
import {
  updateScheduleConfig,
  payPurchaseBatch,
  carryOverPurchaseCycle,
} from "@/app/(admin)/admin/purchase-batches/actions";

const requireUserMock = requireUser as unknown as Mock;
const requireRoleMock = requireRole as unknown as Mock;
const saveImageMock = saveImage as unknown as Mock;

// 신청/결제 액션이 toYearMonthKst(new Date()) 로 당월을 쓰므로 시드도 같은 월로.
const YEAR_MONTH = toYearMonthKst(new Date());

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

// ACTIVE 직원 1명 + 당월 GRANT +20,000 시드(가용 잔액 20,000).
async function createEmployeeWithGrant(i: number) {
  const user = await prisma.user.create({
    data: {
      email: `u${i}@decasight.com`,
      name: `직원${i}`,
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
    },
  });
  await prisma.personalLedger.create({
    data: { userId: user.id, yearMonth: YEAR_MONTH, type: "GRANT", amount: 20000 },
  });
  return user;
}

// 4.1 신청 액션으로 REQUESTED + RESERVE(−) 를 생성. createdId 반환.
async function createRequest(requester: { id: string }, estimated: number) {
  requireUserMock.mockResolvedValue({ id: requester.id, role: "EMPLOYEE" });
  const fd = new FormData();
  fd.set("itemName", "테스트 품목");
  fd.set("itemUrl", "https://example.com/item");
  fd.set("quantity", "1");
  fd.set("estimatedAmount", String(estimated));
  const res = await createPurchaseRequest({ ok: false }, fd);
  expect(res.ok).toBe(true);
  return res.createdId as string;
}

function buildPayFormData(
  items: { requestId: string; actualAmount: number }[],
  receiptsCount = 1,
  note?: string,
) {
  const fd = new FormData();
  fd.set("items", JSON.stringify(items));
  if (note) fd.set("note", note);
  for (let i = 0; i < receiptsCount; i++) {
    fd.append(
      "receipts",
      new File([new Uint8Array([1, 2, 3])], `receipt${i}.jpg`, {
        type: "image/jpeg",
      }),
    );
  }
  return fd;
}

async function ledgerBalance(userId: string) {
  const rows = await prisma.personalLedger.findMany({
    where: { userId },
    select: { type: true, amount: true },
  });
  return computePersonalBalance(rows);
}

beforeEach(() => {
  saveImageMock.mockResolvedValue({
    filePath: `${YEAR_MONTH}/fake-receipt.jpg`,
    originalName: "receipt.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 3,
  });
});

describe("Story 4.2 통합 — 일정·취합·일괄결제·확정차감·이월 (실 PostgreSQL)", () => {
  it("케이스 1: updateScheduleConfig — 단일 행 upsert(재호출해도 1행)", async () => {
    const admin = await createAdmin();
    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });

    const fd = new FormData();
    fd.set("weekday", "3");
    fd.set("cutoffTime", "14:30");
    const res = await updateScheduleConfig({ ok: false }, fd);
    expect(res.ok).toBe(true);

    const config = await prisma.scheduleConfig.findUniqueOrThrow({
      where: { id: "singleton" },
    });
    expect(config.weekday).toBe(3);
    expect(config.cutoffTime).toBe("14:30");
    expect(config.updatedById).toBe(admin.id);

    // 재호출 — upsert 라 행 수는 1 유지, 값만 갱신.
    const fd2 = new FormData();
    fd2.set("weekday", "5");
    fd2.set("cutoffTime", "09:00");
    await updateScheduleConfig({ ok: false }, fd2);
    expect(await prisma.scheduleConfig.count()).toBe(1);
    const updated = await prisma.scheduleConfig.findUniqueOrThrow({
      where: { id: "singleton" },
    });
    expect(updated.weekday).toBe(5);
    expect(updated.cutoffTime).toBe("09:00");
  });

  it("케이스 2: 정상 일괄 결제 — 예상=실제, 확정 차감 2행·배치·영수증", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const reqId = await createRequest(a, 5000); // 예약 -5000, 가용 15000

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData([{ requestId: reqId, actualAmount: 5000 }], 1),
    );
    expect(res.ok).toBe(true);
    expect(res.batchId).toBeTruthy();

    // (a) 신청 전이.
    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("PURCHASED");
    expect(request.batchId).toBe(res.batchId);

    // (b) 확정 차감 2행 — 같은 yearMonth, relatedRequestId 일치.
    const release = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "RESERVE_RELEASE" },
    });
    const spend = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "SPEND" },
    });
    expect(release.amount).toBe(5000);
    expect(release.yearMonth).toBe(YEAR_MONTH);
    expect(spend.amount).toBe(-5000);
    expect(spend.yearMonth).toBe(YEAR_MONTH);

    // (c) 잔액 — 예약 해소·실제 차감 → 15,000, 예약 0.
    const bal = await ledgerBalance(a.id);
    expect(bal.balanceKrw).toBe(15000);
    expect(bal.reservedKrw).toBe(0);

    // (d) 배치 — PAID, totalAmount 5000.
    const batch = await prisma.purchaseBatch.findUniqueOrThrow({
      where: { id: res.batchId },
    });
    expect(batch.status).toBe("PAID");
    expect(batch.totalAmount).toBe(5000);

    // (e) 영수증 — batchId 연결, expenseId null, RECEIPT.
    const att = await prisma.attachment.findMany({
      where: { batchId: res.batchId },
    });
    expect(att).toHaveLength(1);
    expect(att[0].expenseId).toBeNull();
    expect(att[0].type).toBe("RECEIPT");
  });

  it("케이스 3: 실제 < 예상 → 차액 복원 (D3)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const reqId = await createRequest(a, 5000);

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData([{ requestId: reqId, actualAmount: 4500 }], 1),
    );
    expect(res.ok).toBe(true);

    const bal = await ledgerBalance(a.id);
    expect(bal.balanceKrw).toBe(15500); // 20000 - 4500
    const spend = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "SPEND" },
    });
    const release = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: reqId, type: "RESERVE_RELEASE" },
    });
    expect(spend.amount).toBe(-4500);
    expect(release.amount).toBe(5000);
  });

  it("케이스 4: 실제 > 가용 잔액 초과 → 차단·전체 롤백 (AC8)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1); // 가용 20000
    const reqId = await createRequest(a, 5000); // 예약 후 가용 15000

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData([{ requestId: reqId, actualAmount: 25000 }], 1),
    );
    expect(res.ok).toBe(false);

    // 신청은 여전히 REQUESTED, 차감/배치 흔적 없음(롤백).
    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("REQUESTED");
    expect(
      await prisma.personalLedger.count({
        where: { relatedRequestId: reqId, type: "SPEND" },
      }),
    ).toBe(0);
    expect(
      await prisma.personalLedger.count({
        where: { relatedRequestId: reqId, type: "RESERVE_RELEASE" },
      }),
    ).toBe(0);
    expect(await prisma.purchaseBatch.count()).toBe(0);
  });

  it("케이스 5: 다건·신청자별 — 한 번에 결제 (AC2 정합)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const b = await createEmployeeWithGrant(2);
    const reqA = await createRequest(a, 5000);
    const reqB = await createRequest(b, 3000);

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData(
        [
          { requestId: reqA, actualAmount: 5000 },
          { requestId: reqB, actualAmount: 3000 },
        ],
        1,
      ),
    );
    expect(res.ok).toBe(true);

    const ra = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqA } });
    const rb = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqB } });
    expect(ra.status).toBe("PURCHASED");
    expect(rb.status).toBe("PURCHASED");
    expect(ra.batchId).toBe(res.batchId);
    expect(rb.batchId).toBe(res.batchId);

    const batch = await prisma.purchaseBatch.findUniqueOrThrow({
      where: { id: res.batchId },
    });
    expect(batch.totalAmount).toBe(8000);
    expect((await ledgerBalance(a.id)).balanceKrw).toBe(15000);
    expect((await ledgerBalance(b.id)).balanceKrw).toBe(17000);
  });

  it("케이스 6: 이미 취소된 신청 포함 → 거부·전체 롤백 (AC8)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const b = await createEmployeeWithGrant(2);
    const reqA = await createRequest(a, 5000);
    const reqB = await createRequest(b, 3000);

    // A 신청 취소(4.1) — requireUser 를 A 로.
    requireUserMock.mockResolvedValue({ id: a.id, role: "EMPLOYEE" });
    const cancelFd = new FormData();
    cancelFd.set("requestId", reqA);
    const cancelRes = await cancelPurchaseRequest({ ok: false }, cancelFd);
    expect(cancelRes.ok).toBe(true);

    // 취소된 A 를 포함해 결제 시도.
    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData(
        [
          { requestId: reqA, actualAmount: 5000 },
          { requestId: reqB, actualAmount: 3000 },
        ],
        1,
      ),
    );
    expect(res.ok).toBe(false);

    // 배치 없음, B 는 여전히 REQUESTED(전체 미반영).
    expect(await prisma.purchaseBatch.count()).toBe(0);
    const rb = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqB } });
    expect(rb.status).toBe("REQUESTED");
  });

  it("케이스 7: 이월 — CARRIED_OVER 1행, 신청은 REQUESTED 유지 (AC5)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const b = await createEmployeeWithGrant(2);
    const reqA = await createRequest(a, 5000);
    const reqB = await createRequest(b, 3000);

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const fd = new FormData();
    fd.set("note", "담당자 휴가");
    const res = await carryOverPurchaseCycle({ ok: false }, fd);
    expect(res.ok).toBe(true);

    const batch = await prisma.purchaseBatch.findFirstOrThrow({
      where: { status: "CARRIED_OVER" },
    });
    expect(batch.totalAmount).toBe(0);
    expect(batch.note).toBe("담당자 휴가");

    // 신청 2건은 그대로 REQUESTED, 잔액·예약 무변경.
    const ra = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqA } });
    const rb = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqB } });
    expect(ra.status).toBe("REQUESTED");
    expect(rb.status).toBe("REQUESTED");
    expect((await ledgerBalance(a.id)).balanceKrw).toBe(15000); // 예약만 반영
    expect((await ledgerBalance(a.id)).reservedKrw).toBe(5000);
  });

  it("케이스 8: 영수증 0장 → 거부·전체 미반영 (AC3 증빙 필수)", async () => {
    const admin = await createAdmin();
    const a = await createEmployeeWithGrant(1);
    const reqId = await createRequest(a, 5000);

    requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const res = await payPurchaseBatch(
      { ok: false },
      buildPayFormData([{ requestId: reqId, actualAmount: 5000 }], 0), // 영수증 미첨부
    );
    expect(res.ok).toBe(false);
    expect(res.message).toContain("영수증");

    // 결제 흔적 없음 — 신청 REQUESTED, 배치·차감 0.
    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("REQUESTED");
    expect(await prisma.purchaseBatch.count()).toBe(0);
    expect(
      await prisma.personalLedger.count({
        where: { relatedRequestId: reqId, type: "SPEND" },
      }),
    ).toBe(0);
  });
});
