import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { deleteUserCascade } from "@/lib/services/user-delete-service";

// 계정 cascade 삭제 통합 테스트.
// 검증 핵심:
//  1) 대상 사용자와 그에 종속된 데이터(내역·잔액·구매·첨부·참석자·요청)가 모두 삭제된다.
//  2) 다른 사용자의 데이터는 보존된다 — 특히
//     · 남의 회식에 참석자로 들어간 행은 userId 만 null 로(이름 스냅샷 보존),
//     · 남의 요청을 검토한 행은 reviewedById 만 null 로.

async function makeUser(email: string, name: string) {
  return prisma.user.create({
    data: { email, name, hashedPassword: "x", hireDate: new Date("2026-01-01") },
  });
}

describe("deleteUserCascade — 계정 영구 삭제", () => {
  it("대상과 종속 데이터를 모두 지우고, 타인 데이터는 보존한다", async () => {
    const userA = await makeUser("a@decasight.com", "대상직원");
    const userB = await makeUser("b@decasight.com", "타직원");

    // A 소유 회식 내역 E1 + 첨부 + 참석자(B, A) + 그 내역에 대한 A 의 수정요청.
    const e1 = await prisma.expense.create({
      data: {
        payerId: userA.id,
        category: "TEAM_DINNER",
        amount: 30000,
        paidAt: new Date("2026-06-01T00:00:00+09:00"),
        merchant: "식당",
        yearMonth: "2026-06",
      },
    });
    await prisma.attachment.create({
      data: {
        expenseId: e1.id,
        type: "RECEIPT",
        filePath: "2026-06/e1-receipt.jpg",
        originalName: "r.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 10,
      },
    });
    await prisma.expenseAttendee.createMany({
      data: [
        { expenseId: e1.id, userId: userB.id, name: "타직원" },
        { expenseId: e1.id, userId: userA.id, name: "대상직원" },
      ],
    });
    await prisma.editRequest.create({
      data: { expenseId: e1.id, requesterId: userA.id, type: "DELETE", reason: "취소" },
    });

    // A 의 잔액기록 2건 + 구매신청 1건 + 그 신청 첨부.
    await prisma.personalLedger.createMany({
      data: [
        { userId: userA.id, yearMonth: "2026-06", type: "GRANT", amount: 20000 },
        { userId: userA.id, yearMonth: "2026-06", type: "SPEND", amount: -5000 },
      ],
    });
    const pr1 = await prisma.purchaseRequest.create({
      data: {
        requesterId: userA.id,
        itemUrl: "https://example.com/x",
        quantity: 1,
        estimatedAmount: 10000,
        reservedAmount: 10000,
      },
    });
    await prisma.attachment.create({
      data: {
        requestId: pr1.id,
        type: "PRODUCT",
        filePath: "2026-06/pr1-product.jpg",
        originalName: "p.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 10,
      },
    });

    // B 소유 내역 E2 — A 가 참석자로 들어가고, A 가 B 의 요청을 검토한다(보존 대상).
    const e2 = await prisma.expense.create({
      data: {
        payerId: userB.id,
        category: "TEAM_DINNER",
        amount: 40000,
        paidAt: new Date("2026-06-02T00:00:00+09:00"),
        merchant: "식당2",
        yearMonth: "2026-06",
      },
    });
    const att3 = await prisma.expenseAttendee.create({
      data: { expenseId: e2.id, userId: userA.id, name: "대상직원" },
    });
    const edReqB = await prisma.editRequest.create({
      data: {
        expenseId: e2.id,
        requesterId: userB.id,
        type: "DELETE",
        reason: "B의 요청",
        reviewedById: userA.id,
      },
    });

    // 실행
    const result = await deleteUserCascade(userA.id);

    // 1) 반환 건수
    expect(result).toEqual({
      expenses: 1,
      personalLedger: 2,
      purchaseRequests: 1,
      attachments: 2,
      editRequests: 1,
      attendees: 2,
    });

    // 2) 대상·종속 데이터 소멸
    expect(await prisma.user.findUnique({ where: { id: userA.id } })).toBeNull();
    expect(await prisma.expense.findUnique({ where: { id: e1.id } })).toBeNull();
    expect(await prisma.personalLedger.count({ where: { userId: userA.id } })).toBe(0);
    expect(await prisma.purchaseRequest.count({ where: { requesterId: userA.id } })).toBe(0);
    expect(await prisma.attachment.count()).toBe(0); // a1, a2 모두 삭제

    // 3) 타인 데이터 보존
    expect(await prisma.user.findUnique({ where: { id: userB.id } })).not.toBeNull();
    expect(await prisma.expense.findUnique({ where: { id: e2.id } })).not.toBeNull();

    // 3-a) A 가 참석한 B 의 회식 행은 남되 userId 만 null(이름 스냅샷 보존)
    const att3After = await prisma.expenseAttendee.findUnique({ where: { id: att3.id } });
    expect(att3After).not.toBeNull();
    expect(att3After?.userId).toBeNull();
    expect(att3After?.name).toBe("대상직원");

    // 3-b) A 가 검토한 B 의 요청은 남되 reviewedById 만 null
    const edReqBAfter = await prisma.editRequest.findUnique({ where: { id: edReqB.id } });
    expect(edReqBAfter).not.toBeNull();
    expect(edReqBAfter?.reviewedById).toBeNull();
  });

  it("종속 데이터가 없는 계정도 정상 삭제된다", async () => {
    const u = await makeUser("clean@decasight.com", "깨끗한직원");
    const result = await deleteUserCascade(u.id);
    expect(result).toEqual({
      expenses: 0,
      personalLedger: 0,
      purchaseRequests: 0,
      attachments: 0,
      editRequests: 0,
      attendees: 0,
    });
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
  });
});
