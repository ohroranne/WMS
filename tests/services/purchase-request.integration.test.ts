import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";

// 외부 의존만 mock 하고 실제 DB 트랜잭션을 검증한다(통합 테스트의 핵심).
// - next/cache: Next 런타임 밖에서 revalidatePath 가 throw 하지 않게.
// - @/lib/auth: next-auth 세션 로드를 우회하고 신청자를 직접 주입.
// (사진 업로드 없으므로 @/lib/files mock 불필요.)
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import { requireUser } from "@/lib/auth";
import {
  createPurchaseRequest,
  cancelPurchaseRequest,
} from "@/app/(employee)/purchases/actions";
import { computePersonalBalance } from "@/lib/domain/personal-snack";

const requireUserMock = requireUser as unknown as Mock;

const ITEM_URL = "https://example.com/product/123";

// 신청 시점 KST 월(액션 내부 toYearMonthKst(new Date()) 과 일치해야 함).
function currentYearMonthKst(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}
const YEAR_MONTH = currentYearMonthKst();

// ACTIVE 직원 1명 + 당월 GRANT 시드 → 가용 잔액 grantKrw 만들기.
async function createEmployeeWithGrant(grantKrw: number) {
  const user = await prisma.user.create({
    data: {
      email: `buyer-${Math.abs(grantKrw)}-${YEAR_MONTH}@decasight.com`,
      name: "구매직원",
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
      status: "ACTIVE",
    },
  });
  await prisma.personalLedger.create({
    data: {
      userId: user.id,
      yearMonth: YEAR_MONTH,
      type: "GRANT",
      amount: grantKrw,
    },
  });
  return user;
}

function buildCreateFd(opts: {
  itemName?: string;
  itemUrl?: string;
  quantity: string;
  estimatedAmount: string;
}) {
  const fd = new FormData();
  fd.set("itemName", opts.itemName ?? "테스트 품목");
  fd.set("itemUrl", opts.itemUrl ?? ITEM_URL);
  fd.set("quantity", opts.quantity);
  fd.set("estimatedAmount", opts.estimatedAmount);
  return fd;
}

function buildCancelFd(requestId: string) {
  const fd = new FormData();
  fd.set("requestId", requestId);
  return fd;
}

// 한 직원의 당월 가용 잔액·예약액을 재조회.
async function readBalance(userId: string) {
  const entries = await prisma.personalLedger.findMany({
    where: { userId, yearMonth: YEAR_MONTH },
    select: { type: true, amount: true },
  });
  return computePersonalBalance(entries);
}

beforeEach(() => {
  requireUserMock.mockReset();
});

describe("createPurchaseRequest / cancelPurchaseRequest — 실 PostgreSQL 예약·취소 정합성", () => {
  it("케이스1 정상 신청·예약: PurchaseRequest + RESERVE(-) 가 원자적으로 기록되고 가용 잔액이 차감된다", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const result = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({
        itemName: "엠오이칼 레몬 캔디",
        quantity: "1",
        estimatedAmount: "5000",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.createdId).toBeTruthy();

    // (a) PurchaseRequest 1건 — REQUESTED·예약액 5000·품목명 저장.
    const pr = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: result.createdId! },
    });
    expect(pr.status).toBe("REQUESTED");
    expect(pr.reservedAmount).toBe(5_000);
    expect(pr.estimatedAmount).toBe(5_000);
    expect(pr.requesterId).toBe(user.id);
    expect(pr.itemName).toBe("엠오이칼 레몬 캔디");

    // (b) RESERVE 원장 행 — amount -5000, relatedRequestId, 당월.
    const reserve = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: pr.id, type: "RESERVE" },
    });
    expect(reserve.amount).toBe(-5_000);
    expect(reserve.yearMonth).toBe(YEAR_MONTH);

    // (c) 가용 잔액 15000·예약 5000.
    const balance = await readBalance(user.id);
    expect(balance.balanceKrw).toBe(15_000);
    expect(balance.reservedKrw).toBe(5_000);
  });

  it("케이스2 잔액 초과 거부(AC2): 예상금액 > 가용이면 ok=false·PurchaseRequest/RESERVE 0건", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const result = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "25000" }),
    );

    expect(result.ok).toBe(false);
    expect(await prisma.purchaseRequest.count({ where: { requesterId: user.id } })).toBe(0);
    expect(
      await prisma.personalLedger.count({ where: { userId: user.id, type: "RESERVE" } }),
    ).toBe(0);
  });

  it("케이스3 예약 누적 충돌(AC3): 먼저 15000 예약 후 10000 신청 → 가용 5000 초과로 거부", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const first = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "15000" }),
    );
    expect(first.ok).toBe(true);

    // 가용 5000 남음 → 10000 신청은 초과.
    const second = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "10000" }),
    );
    expect(second.ok).toBe(false);

    // 신청은 첫 1건만, RESERVE 도 1건만.
    expect(await prisma.purchaseRequest.count({ where: { requesterId: user.id } })).toBe(1);
    expect(
      await prisma.personalLedger.count({ where: { userId: user.id, type: "RESERVE" } }),
    ).toBe(1);
    const balance = await readBalance(user.id);
    expect(balance.balanceKrw).toBe(5_000);
    expect(balance.reservedKrw).toBe(15_000);
  });

  it("케이스4 취소 복원(AC5): RESERVE_RELEASE(+) 가 같은 yearMonth 로 기록되고 잔액 완전 복원", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const created = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "5000" }),
    );
    expect(created.ok).toBe(true);

    const cancel = await cancelPurchaseRequest(
      { ok: false },
      buildCancelFd(created.createdId!),
    );
    expect(cancel.ok).toBe(true);

    // (a) 상태 CANCELLED.
    const pr = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: created.createdId! },
    });
    expect(pr.status).toBe("CANCELLED");

    // (b) RESERVE_RELEASE 행 +5000, 원 RESERVE 와 같은 달.
    const release = await prisma.personalLedger.findFirstOrThrow({
      where: { relatedRequestId: pr.id, type: "RESERVE_RELEASE" },
    });
    expect(release.amount).toBe(5_000);
    expect(release.yearMonth).toBe(YEAR_MONTH);

    // (c) 완전 복원.
    const balance = await readBalance(user.id);
    expect(balance.balanceKrw).toBe(20_000);
    expect(balance.reservedKrw).toBe(0);
  });

  it("케이스5 취소 불가 상태(AC10): BATCHED 강제 후 취소 시도 → ok=false·RESERVE_RELEASE 0건", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const created = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "5000" }),
    );
    expect(created.ok).toBe(true);

    // 관리자 취합으로 진입했다고 가정 — BATCHED 강제.
    await prisma.purchaseRequest.update({
      where: { id: created.createdId! },
      data: { status: "BATCHED" },
    });

    const cancel = await cancelPurchaseRequest(
      { ok: false },
      buildCancelFd(created.createdId!),
    );
    expect(cancel.ok).toBe(false);

    // 예약 유지 — RESERVE_RELEASE 0건, 가용 여전히 15000.
    expect(
      await prisma.personalLedger.count({
        where: { userId: user.id, type: "RESERVE_RELEASE" },
      }),
    ).toBe(0);
    const balance = await readBalance(user.id);
    expect(balance.balanceKrw).toBe(15_000);
  });

  it("케이스6 이중 취소 race: 같은 신청 2회 취소 → 2회차 ok=false·RESERVE_RELEASE 정확히 1건", async () => {
    const user = await createEmployeeWithGrant(20_000);
    requireUserMock.mockResolvedValue({ id: user.id, role: "EMPLOYEE" });

    const created = await createPurchaseRequest(
      { ok: false },
      buildCreateFd({ quantity: "1", estimatedAmount: "5000" }),
    );
    expect(created.ok).toBe(true);

    const first = await cancelPurchaseRequest(
      { ok: false },
      buildCancelFd(created.createdId!),
    );
    expect(first.ok).toBe(true);

    const second = await cancelPurchaseRequest(
      { ok: false },
      buildCancelFd(created.createdId!),
    );
    expect(second.ok).toBe(false);

    // 중복 복원 없음 — RESERVE_RELEASE 정확히 1건, 잔액 20000(이중 복원 아님).
    expect(
      await prisma.personalLedger.count({
        where: { userId: user.id, type: "RESERVE_RELEASE" },
      }),
    ).toBe(1);
    const balance = await readBalance(user.id);
    expect(balance.balanceKrw).toBe(20_000);
    expect(balance.reservedKrw).toBe(0);
  });
});
