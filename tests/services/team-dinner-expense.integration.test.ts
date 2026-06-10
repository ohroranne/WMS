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
import { createTeamDinnerExpense } from "@/app/(shared)/expenses/team-dinner/actions";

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

// 등록 폼과 동일한 FormData 를 구성한다.
function buildFormData(opts: {
  amount: string;
  attendeeUserIds: string[];
  externalAttendees?: string;
}) {
  const fd = new FormData();
  fd.set("amount", opts.amount);
  fd.set("paidAt", PAID_AT);
  fd.set("merchant", "맛있는집");
  fd.set("dinnerRound", "6월 제1회 회식");
  if (opts.externalAttendees) fd.set("externalAttendees", opts.externalAttendees);
  for (const id of opts.attendeeUserIds) fd.append("attendeeUserIds", id);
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

describe("createTeamDinnerExpense — 실제 PostgreSQL 4테이블 트랜잭션·SPEND·참석자 검증", () => {
  it("정상 등록: Expense+Attachment+ExpenseAttendee[]+SPEND 가 원자적으로 기록되고 잔액이 차감된다", async () => {
    // ACTIVE 직원 3명(= GRANT 인원 3 → 회식비 예산 60,000). payer 는 그중 1명.
    const [payer, emp2, emp3] = await Promise.all([
      createUser(1),
      createUser(2),
      createUser(3),
    ]);
    requireUserMock.mockResolvedValue({ id: payer.id, role: "EMPLOYEE" });

    const fd = buildFormData({
      amount: "30000",
      attendeeUserIds: [emp2.id, emp3.id], // 직원 2명
      externalAttendees: "외부손님1, 외부손님2", // 외부 2명
    });

    const result = await createTeamDinnerExpense({ ok: false }, fd);

    expect(result.ok).toBe(true);
    expect(result.createdId).toBeTruthy();

    // (1) Expense 1건 — 결제자·금액·카테고리·월 정합.
    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: result.createdId! },
    });
    expect(expense.category).toBe("TEAM_DINNER");
    expect(expense.amount).toBe(30000);
    expect(expense.payerId).toBe(payer.id);
    expect(expense.yearMonth).toBe(YEAR_MONTH);

    // (2) Attachment 1건(영수증).
    const attachments = await prisma.attachment.findMany({
      where: { expenseId: expense.id },
    });
    expect(attachments).toHaveLength(1);
    expect(attachments[0].type).toBe("RECEIPT");

    // (3) ExpenseAttendee 4건 — 직원 2(userId 연결) + 외부 2(userId null).
    const attendees = await prisma.expenseAttendee.findMany({
      where: { expenseId: expense.id },
    });
    expect(attendees).toHaveLength(4);
    expect(attendees.filter((a) => a.userId !== null)).toHaveLength(2);
    expect(attendees.filter((a) => a.userId === null).map((a) => a.name).sort()).toEqual([
      "외부손님1",
      "외부손님2",
    ]);

    // (4) SPEND 원장 1건 — 금액은 음수(-30,000), 원 지출 soft pointer 연결.
    const spends = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: YEAR_MONTH, type: "SPEND" },
    });
    expect(spends).toHaveLength(1);
    expect(spends[0].amount).toBe(-30000);
    expect(spends[0].relatedExpenseId).toBe(expense.id);

    // (5) 잔액 = GRANT(3×20,000=60,000) - SPEND(30,000) = 30,000.
    const { getCommonBudgetBalanceKrw } = await import(
      "@/lib/services/common-budget-service"
    );
    expect(await getCommonBudgetBalanceKrw("TEAM_DINNER", YEAR_MONTH)).toBe(30000);
  });

  it("비ACTIVE 직원을 참석자로 넣으면 거부되고, 어떤 행도 생성되지 않는다(원자성)", async () => {
    const payer = await createUser(1);
    const inactive = await createUser(9, "INACTIVE");
    requireUserMock.mockResolvedValue({ id: payer.id, role: "EMPLOYEE" });

    const fd = buildFormData({
      amount: "30000",
      attendeeUserIds: [inactive.id], // 비ACTIVE → 거부되어야 함
    });

    const result = await createTeamDinnerExpense({ ok: false }, fd);

    expect(result.ok).toBe(false);
    expect(result.message).toContain("직원 정보를 확인할 수 없습니다");

    // 거부는 트랜잭션·GRANT 생성 이전 단계라, 어떤 흔적도 남지 않아야 한다.
    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.expenseAttendee.count()).toBe(0);
    expect(await prisma.commonBudgetLedger.count()).toBe(0);
  });
});
