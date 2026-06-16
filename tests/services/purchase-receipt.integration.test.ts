import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

// Story 4.3 수령 확인 — 외부 의존만 mock 하고 실제 DB 트랜잭션을 검증한다(3.2.1 통합 인프라).
// - next/cache: Next 런타임 밖에서 revalidatePath 가 throw 하지 않게.
// - @/lib/auth: requireUser(수령 확인·신청)·requireRole(4.2 결제 시드) 양쪽 주입.
// - @/lib/files: saveImage 만 디스크 IO 우회(호출마다 고유 filePath 반환 — 공용 사진 공유 검증용).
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
  confirmPurchaseReceipt,
} from "@/app/(employee)/purchases/actions";
import { payPurchaseBatch } from "@/app/(admin)/admin/purchase-batches/actions";

const requireUserMock = requireUser as unknown as Mock;
const requireRoleMock = requireRole as unknown as Mock;
const saveImageMock = saveImage as unknown as Mock;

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

// ACTIVE 직원 1명 + 당월 GRANT +20,000(가용 잔액 20,000).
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

// 4.1 신청 액션으로 REQUESTED + RESERVE(−) 생성. createdId 반환.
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
) {
  const fd = new FormData();
  fd.set("items", JSON.stringify(items));
  fd.append(
    "receipts",
    new File([new Uint8Array([1, 2, 3])], "receipt.jpg", {
      type: "image/jpeg",
    }),
  );
  return fd;
}

// 4.1 신청 → 4.2 일괄 결제로 "결제완료(PURCHASED)" 상태를 만든다. reqId 반환.
async function seedPurchased(
  admin: { id: string },
  requester: { id: string },
  estimated: number,
  actual: number,
) {
  const reqId = await createRequest(requester, estimated);
  requireRoleMock.mockResolvedValue({ id: admin.id, role: "ADMIN" });
  const res = await payPurchaseBatch(
    { ok: false },
    buildPayFormData([{ requestId: reqId, actualAmount: actual }]),
  );
  expect(res.ok).toBe(true);
  return reqId;
}

function buildReceiptFormData(
  requestIds: string[],
  photoCount = 1,
  acknowledged = true,
) {
  const fd = new FormData();
  fd.set("requestIds", JSON.stringify(requestIds));
  if (acknowledged) fd.set("acknowledged", "on");
  for (let i = 0; i < photoCount; i++) {
    fd.append(
      "product",
      new File([new Uint8Array([1, 2, 3])], `product${i}.jpg`, {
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
  // 호출마다 고유 filePath — 묶음 공용 사진이 신청마다 같은 path 로 연결되는지 검증 가능.
  let n = 0;
  saveImageMock.mockImplementation(async () => {
    n += 1;
    return {
      filePath: `${YEAR_MONTH}/fake-product-${n}.jpg`,
      originalName: `product${n}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 3,
    };
  });
});

describe("Story 4.3 통합 — 수령 확인·물품 사진·권한·race (실 PostgreSQL)", () => {
  it("케이스 1: 단건 정상 수령 확인 — RECEIVED·PRODUCT 1행·잔액 무변동(D5)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const reqId = await seedPurchased(admin, emp, 5000, 5000);

    const before = (await ledgerBalance(emp.id)).balanceKrw;

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([reqId], 1),
    );
    expect(res.ok).toBe(true);

    // (a) 상태 전이 + receivedAt.
    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("RECEIVED");
    expect(request.receivedAt).not.toBeNull();

    // (b) 물품 사진 Attachment 1행 — requestId 연결, expenseId·batchId null, PRODUCT.
    const photos = await prisma.attachment.findMany({
      where: { requestId: reqId, type: "PRODUCT" },
    });
    expect(photos).toHaveLength(1);
    expect(photos[0].expenseId).toBeNull();
    expect(photos[0].batchId).toBeNull();

    // (c) 잔액 무변동 — 이미 4.2 SPEND 확정 차감, 수령 확인은 원장 무영향.
    const after = (await ledgerBalance(emp.id)).balanceKrw;
    expect(after).toBe(before);
  });

  it("케이스 2: 묶음 수령(AC1·D3) — 2건 모두 RECEIVED, 신청×사진=4행(공용 사진 공유)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const reqA = await seedPurchased(admin, emp, 5000, 5000);
    const reqB = await seedPurchased(admin, emp, 3000, 3000);

    const before = (await ledgerBalance(emp.id)).balanceKrw;

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([reqA, reqB], 2), // 공용 사진 2장
    );
    expect(res.ok).toBe(true);

    const ra = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqA } });
    const rb = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqB } });
    expect(ra.status).toBe("RECEIVED");
    expect(rb.status).toBe("RECEIVED");
    expect(ra.receivedAt).not.toBeNull();
    expect(rb.receivedAt).not.toBeNull();

    // A·B 각각 PRODUCT 2행(신청 2 × 사진 2 = 4행).
    const photosA = await prisma.attachment.findMany({
      where: { requestId: reqA, type: "PRODUCT" },
    });
    const photosB = await prisma.attachment.findMany({
      where: { requestId: reqB, type: "PRODUCT" },
    });
    expect(photosA).toHaveLength(2);
    expect(photosB).toHaveLength(2);
    // 공용 사진 공유 — A 와 B 가 같은 filePath 집합을 참조.
    expect(new Set(photosA.map((p) => p.filePath))).toEqual(
      new Set(photosB.map((p) => p.filePath)),
    );

    // 잔액 무변동(두 신청 모두 이미 확정 차감).
    expect((await ledgerBalance(emp.id)).balanceKrw).toBe(before);
  });

  it("케이스 3: 사진 누락 → 거부·상태 PURCHASED 유지·PRODUCT 0행", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const reqId = await seedPurchased(admin, emp, 5000, 5000);

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([reqId], 0), // 사진 미첨부
    );
    expect(res.ok).toBe(false);

    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("PURCHASED");
    expect(
      await prisma.attachment.count({ where: { requestId: reqId, type: "PRODUCT" } }),
    ).toBe(0);
  });

  it("케이스 4: 수령·보관 책임 미확인 → 거부·상태 무변동·PRODUCT 0행", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const reqId = await seedPurchased(admin, emp, 5000, 5000);

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([reqId], 1, false), // acknowledged 미체크
    );
    expect(res.ok).toBe(false);

    const request = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: reqId },
    });
    expect(request.status).toBe("PURCHASED");
    expect(
      await prisma.attachment.count({ where: { requestId: reqId, type: "PRODUCT" } }),
    ).toBe(0);
  });

  it("케이스 5: 타인 신청 포함 → 본인+상태 가드 개수 불일치·전체 미반영(롤백)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const other = await createEmployeeWithGrant(2);
    const mine = await seedPurchased(admin, emp, 5000, 5000);
    const others = await seedPurchased(admin, other, 3000, 3000);

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([mine, others], 1),
    );
    expect(res.ok).toBe(false);

    // 어느 신청도 전이 안 됨 — 본인 것도 PURCHASED 유지.
    const rMine = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: mine } });
    const rOther = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: others } });
    expect(rMine.status).toBe("PURCHASED");
    expect(rOther.status).toBe("PURCHASED");
    expect(await prisma.attachment.count({ where: { type: "PRODUCT" } })).toBe(0);
  });

  it("케이스 6: 수령 불가 상태(REQUESTED) 포함 → 개수 불일치·상태 무변동·PRODUCT 0행", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const purchased = await seedPurchased(admin, emp, 5000, 5000);
    // 결제 전 REQUESTED 신청(수령 불가)을 같은 직원으로 추가.
    const requested = await createRequest(emp, 2000);

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([purchased, requested], 1),
    );
    expect(res.ok).toBe(false);

    const rP = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: purchased } });
    const rR = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: requested } });
    expect(rP.status).toBe("PURCHASED");
    expect(rR.status).toBe("REQUESTED");
    expect(await prisma.attachment.count({ where: { type: "PRODUCT" } })).toBe(0);
  });

  it("케이스 7: 묶음 중 일부가 이미 수령됨 → 거부·나머지도 미반영(전체 롤백)", async () => {
    const admin = await createAdmin();
    const emp = await createEmployeeWithGrant(1);
    const reqA = await seedPurchased(admin, emp, 5000, 5000);
    const reqB = await seedPurchased(admin, emp, 3000, 3000);

    // 호출 직전 B 를 외부에서 RECEIVED 로 변경(동시 수령 시뮬레이션).
    await prisma.purchaseRequest.update({
      where: { id: reqB },
      data: { status: "RECEIVED", receivedAt: new Date() },
    });

    requireUserMock.mockResolvedValue({ id: emp.id, role: "EMPLOYEE" });
    const res = await confirmPurchaseReceipt(
      { ok: false },
      buildReceiptFormData([reqA, reqB], 1),
    );
    expect(res.ok).toBe(false);

    // A 도 PURCHASED 유지(전체 롤백) — 부분 수령·고아 사진 없음.
    const ra = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqA } });
    expect(ra.status).toBe("PURCHASED");
    expect(
      await prisma.attachment.count({ where: { requestId: reqA, type: "PRODUCT" } }),
    ).toBe(0);
  });
});
