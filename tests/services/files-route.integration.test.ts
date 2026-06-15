import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";

// Story 4.2 (TEST-001) — 보호된 파일 서빙 /api/files/[id] 권한 분기 검증.
// 결제+인증 경로이므로 authz 분기를 자동 테스트로 락한다:
//   - 배치 영수증(batchId, expense=null): 로그인 전 직원 조회 허용 / 비로그인 401 (v0.3 결정)
//   - 개인 간식비 첨부(expense): 본인·관리자만 / 타인 403 (기존 정책 회귀 가드)
//   - 공유 카테고리(회식비): 로그인 전 직원 200
// config.uploadDir 을 임시 폴더로 모킹하고 실제 파일을 써서 200(디스크 읽기)까지 검증.
vi.mock("@/lib/config", () => ({
  config: {
    get uploadDir() {
      return process.env.UPLOAD_DIR ?? "./data/uploads";
    },
  },
}));
// 라우트는 @/lib/auth 의 auth() 만 사용. 세션을 케이스별로 주입.
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { GET } from "@/app/api/files/[id]/route";

const authMock = auth as unknown as Mock;

let tmpDir: string;
let originalUploadDir: string | undefined;

beforeEach(async () => {
  originalUploadDir = process.env.UPLOAD_DIR;
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "welfare-filesroute-"));
  process.env.UPLOAD_DIR = tmpDir;
});

afterEach(async () => {
  if (originalUploadDir === undefined) delete process.env.UPLOAD_DIR;
  else process.env.UPLOAD_DIR = originalUploadDir;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// 실제 디스크에 파일 1개 작성(200 경로의 fs.readFile 성공용).
async function writeStored(relPath: string) {
  const abs = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from([1, 2, 3]));
}

async function createUser(i: number, role: "ADMIN" | "EMPLOYEE" = "EMPLOYEE") {
  return prisma.user.create({
    data: {
      email: `u${i}@decasight.com`,
      name: `유저${i}`,
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
      role,
    },
  });
}

// 라우트 핸들러 직접 호출 — context.params 는 Promise.
function call(id: string) {
  return GET(new Request(`http://localhost/api/files/${id}`), {
    params: Promise.resolve({ id }),
  });
}

// 공통 시드: owner(직원)·other(직원)·admin + 개인 간식비 첨부·배치 영수증·회식비 첨부.
async function seed() {
  const owner = await createUser(1);
  const other = await createUser(2);
  const admin = await createUser(3, "ADMIN");

  const personalExpense = await prisma.expense.create({
    data: {
      payerId: owner.id,
      category: "PERSONAL_SNACK",
      amount: 5000,
      paidAt: new Date("2026-06-10"),
      merchant: "편의점",
      yearMonth: "2026-06",
    },
  });
  const personalAtt = await prisma.attachment.create({
    data: {
      expenseId: personalExpense.id,
      type: "RECEIPT",
      filePath: "2026-06/personal.jpg",
      originalName: "personal.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 3,
    },
  });
  await writeStored("2026-06/personal.jpg");

  const dinnerExpense = await prisma.expense.create({
    data: {
      payerId: owner.id,
      category: "TEAM_DINNER",
      amount: 30000,
      paidAt: new Date("2026-06-10"),
      merchant: "고깃집",
      yearMonth: "2026-06",
    },
  });
  const dinnerAtt = await prisma.attachment.create({
    data: {
      expenseId: dinnerExpense.id,
      type: "RECEIPT",
      filePath: "2026-06/dinner.jpg",
      originalName: "dinner.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 3,
    },
  });
  await writeStored("2026-06/dinner.jpg");

  const batch = await prisma.purchaseBatch.create({
    data: {
      scheduledAt: new Date("2026-06-15T11:00:00+09:00"),
      closedAt: new Date("2026-06-15T11:30:00+09:00"),
      status: "PAID",
      totalAmount: 5000,
      adminId: admin.id,
    },
  });
  const batchAtt = await prisma.attachment.create({
    data: {
      batchId: batch.id,
      expenseId: null,
      type: "RECEIPT",
      filePath: "2026-06/batch.jpg",
      originalName: "batch.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 3,
    },
  });
  await writeStored("2026-06/batch.jpg");

  // Story 4.3: 수령 물품 사진(requestId, PRODUCT) — 개인 증빙 → 본인·관리자만.
  const purchaseRequest = await prisma.purchaseRequest.create({
    data: {
      requesterId: owner.id,
      itemUrl: "https://example.com/item",
      quantity: 1,
      estimatedAmount: 5000,
      reservedAmount: 5000,
      status: "RECEIVED",
      receivedAt: new Date("2026-06-15T12:00:00+09:00"),
    },
  });
  const productAtt = await prisma.attachment.create({
    data: {
      requestId: purchaseRequest.id,
      expenseId: null,
      batchId: null,
      type: "PRODUCT",
      filePath: "2026-06/product.jpg",
      originalName: "product.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 3,
    },
  });
  await writeStored("2026-06/product.jpg");

  return { owner, other, admin, personalAtt, dinnerAtt, batchAtt, productAtt };
}

function login(user: { id: string; role?: string }) {
  authMock.mockResolvedValue({
    user: { id: user.id, role: user.role ?? "EMPLOYEE" },
  });
}

describe("Story 4.2 — /api/files/[id] 권한 분기 (실 PostgreSQL)", () => {
  it("비로그인 → 배치 영수증 401", async () => {
    const { batchAtt } = await seed();
    authMock.mockResolvedValue(null);
    const res = await call(batchAtt.id);
    expect(res.status).toBe(401);
  });

  it("배치 영수증 → 로그인한 다른 직원도 200 (전 직원 조회, v0.3)", async () => {
    const { other, batchAtt } = await seed();
    login(other);
    const res = await call(batchAtt.id);
    expect(res.status).toBe(200);
  });

  it("개인 간식비 첨부 → 타인 직원 403 (회귀 가드)", async () => {
    const { other, personalAtt } = await seed();
    login(other);
    const res = await call(personalAtt.id);
    expect(res.status).toBe(403);
  });

  it("개인 간식비 첨부 → 본인 200", async () => {
    const { owner, personalAtt } = await seed();
    login(owner);
    const res = await call(personalAtt.id);
    expect(res.status).toBe(200);
  });

  it("개인 간식비 첨부 → 관리자 200", async () => {
    const { admin, personalAtt } = await seed();
    login({ id: admin.id, role: "ADMIN" });
    const res = await call(personalAtt.id);
    expect(res.status).toBe(200);
  });

  it("회식비(공유 카테고리) 첨부 → 로그인한 다른 직원 200", async () => {
    const { other, dinnerAtt } = await seed();
    login(other);
    const res = await call(dinnerAtt.id);
    expect(res.status).toBe(200);
  });

  it("존재하지 않는 첨부 → 404", async () => {
    await seed();
    login({ id: "x", role: "EMPLOYEE" });
    const res = await call("nonexistent-id");
    expect(res.status).toBe(404);
  });

  // Story 4.3 (AC9) — 물품 실물 사진(requestId, 개인 증빙)은 본인·관리자만.
  it("물품 사진 → 본인(신청자) 200", async () => {
    const { owner, productAtt } = await seed();
    login(owner);
    const res = await call(productAtt.id);
    expect(res.status).toBe(200);
  });

  it("물품 사진 → 타인 직원 403 (개인 증빙 유출 방지)", async () => {
    const { other, productAtt } = await seed();
    login(other);
    const res = await call(productAtt.id);
    expect(res.status).toBe(403);
  });

  it("물품 사진 → 관리자 200", async () => {
    const { admin, productAtt } = await seed();
    login({ id: admin.id, role: "ADMIN" });
    const res = await call(productAtt.id);
    expect(res.status).toBe(200);
  });

  it("물품 사진 → 비로그인 401", async () => {
    const { productAtt } = await seed();
    authMock.mockResolvedValue(null);
    const res = await call(productAtt.id);
    expect(res.status).toBe(401);
  });
});
