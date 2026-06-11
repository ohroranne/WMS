import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prisma } from "@/lib/db";

// 외부 의존만 mock 하고 실제 DB 트랜잭션을 검증한다(통합 테스트의 핵심).
// - next/cache: Next 런타임 밖에서 revalidatePath 가 throw 하지 않게.
// - @/lib/auth: next-auth 세션 로드를 우회하고 결제자(payer)를 직접 주입.
// - @/lib/files: 디스크 IO 를 우회(saveImage 만 대체, MIME/용량 상수는 실제 유지).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/files", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/files")>();
  return { ...actual, saveImage: vi.fn() };
});

import { requireUser } from "@/lib/auth";
import { saveImage } from "@/lib/files";
import { createCommonWelfareExpense } from "@/app/(shared)/expenses/common-welfare/actions";

const requireUserMock = requireUser as unknown as Mock;
const saveImageMock = saveImage as unknown as Mock;

// 결제일은 액션 내부가 실제 "오늘(KST)" 과 비교하므로, 당월·과거 일자를 쓴다.
const PAID_AT = "2026-06-01";
const YEAR_MONTH = "2026-06";

// ACTIVE 직원 1명 생성 헬퍼.
async function createUser(i: number, status: "ACTIVE" | "INACTIVE" = "ACTIVE") {
  return prisma.user.create({
    data: {
      email: `u${i}@decasight.com`,
      name: `사용자${i}`,
      hashedPassword: "x",
      hireDate: new Date("2026-01-01"),
      status,
    },
  });
}

// 등록 폼과 동일한 FormData 를 구성한다. 회식비와 달리 참석자·회차가 없고 품목(items)이 필수.
function buildFormData(opts: { amount: string; items?: string }) {
  const fd = new FormData();
  fd.set("amount", opts.amount);
  fd.set("paidAt", PAID_AT);
  fd.set("merchant", "○○문구");
  fd.set("items", opts.items ?? "A4 용지 5박스");
  fd.set("photo", new File([new Uint8Array([1, 2, 3])], "receipt.jpg", { type: "image/jpeg" }));
  return fd;
}

beforeEach(() => {
  // saveImage 는 디스크 대신 가짜 저장 메타를 반환(Attachment.create 가 쓰는 필드 전부).
  saveImageMock.mockResolvedValue({
    filePath: `${YEAR_MONTH}/fake-receipt.jpg`,
    originalName: "receipt.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 3,
  });
});

describe("createCommonWelfareExpense — 실제 PostgreSQL 3테이블 트랜잭션·SPEND·예산 초과 경고", () => {
  it("정상 등록: Expense+Attachment+SPEND 가 원자적으로 기록되고 잔액이 차감된다(ExpenseAttendee 0건)", async () => {
    // ACTIVE 직원 3명(= GRANT 인원 3 → 공용비 예산 3×10,000=30,000). payer 는 그중 1명.
    const [payer] = await Promise.all([
      createUser(1),
      createUser(2),
      createUser(3),
    ]);
    requireUserMock.mockResolvedValue({ id: payer.id, role: "EMPLOYEE" });

    const fd = buildFormData({ amount: "12000", items: "A4 용지 5박스" });

    const result = await createCommonWelfareExpense({ ok: false }, fd);

    expect(result.ok).toBe(true);
    expect(result.createdId).toBeTruthy();

    // (1) Expense 1건 — 결제자·금액·카테고리·월·품목 정합.
    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: result.createdId! },
    });
    expect(expense.category).toBe("COMMON_WELFARE");
    expect(expense.amount).toBe(12000);
    expect(expense.payerId).toBe(payer.id);
    expect(expense.yearMonth).toBe(YEAR_MONTH);
    expect(expense.items).toBe("A4 용지 5박스");

    // (2) Attachment 1건(영수증).
    const attachments = await prisma.attachment.findMany({
      where: { expenseId: expense.id },
    });
    expect(attachments).toHaveLength(1);
    expect(attachments[0].type).toBe("RECEIPT");

    // (3) ExpenseAttendee 0건 — 공용비는 참석자 개념이 없다(명시 검증).
    const attendees = await prisma.expenseAttendee.findMany({
      where: { expenseId: expense.id },
    });
    expect(attendees).toHaveLength(0);

    // (4) SPEND 원장 1건 — 금액은 음수(-12,000), 원 지출 soft pointer 연결.
    const spends = await prisma.commonBudgetLedger.findMany({
      where: { category: "COMMON_WELFARE", yearMonth: YEAR_MONTH, type: "SPEND" },
    });
    expect(spends).toHaveLength(1);
    expect(spends[0].amount).toBe(-12000);
    expect(spends[0].relatedExpenseId).toBe(expense.id);

    // (5) 잔액 = GRANT(3×10,000=30,000) - SPEND(12,000) = 18,000.
    const { getCommonBudgetBalanceKrw } = await import(
      "@/lib/services/common-budget-service"
    );
    expect(await getCommonBudgetBalanceKrw("COMMON_WELFARE", YEAR_MONTH)).toBe(
      18000,
    );
  });

  it("예산 초과: 차단하지 않고 경고만(대표 승인 문구 없음)·SPEND 기록되어 잔액 음수 허용", async () => {
    // ACTIVE 직원 2명 → 공용비 예산 2×10,000=20,000. 그보다 큰 금액을 등록.
    const [payer] = await Promise.all([createUser(1), createUser(2)]);
    requireUserMock.mockResolvedValue({ id: payer.id, role: "EMPLOYEE" });

    const fd = buildFormData({ amount: "50000" });

    const result = await createCommonWelfareExpense({ ok: false }, fd);

    // 차단하지 않는다(경고만).
    expect(result.ok).toBe(true);
    // 성공 메시지에 초과 안내가 포함되되, "대표 승인" 문구는 없어야 한다(규정 5.1조).
    expect(result.message).toContain("초과");
    expect(result.message).not.toContain("대표 승인");

    // SPEND 가 기록되어 잔액이 음수(20,000 - 50,000 = -30,000)여도 정상.
    const { getCommonBudgetBalanceKrw } = await import(
      "@/lib/services/common-budget-service"
    );
    expect(await getCommonBudgetBalanceKrw("COMMON_WELFARE", YEAR_MONTH)).toBe(
      -30000,
    );
  });

  it("영수증 누락: 거부되고 어떤 행도 생성되지 않는다(원자성)", async () => {
    const payer = await createUser(1);
    requireUserMock.mockResolvedValue({ id: payer.id, role: "EMPLOYEE" });

    const fd = buildFormData({ amount: "12000" });
    fd.delete("photo"); // 사진 미첨부 → 서버 경계 거부

    const result = await createCommonWelfareExpense({ ok: false }, fd);

    expect(result.ok).toBe(false);
    expect(result.message).toContain("영수증 사진");

    // 거부는 트랜잭션·GRANT 생성 이전 단계라, 어떤 흔적도 남지 않아야 한다.
    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.commonBudgetLedger.count()).toBe(0);
  });
});
