import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { ensureCurrentMonthCommonGrant } from "@/lib/services/common-budget-service";

describe("ensureCurrentMonthCommonGrant — 실제 PostgreSQL advisory lock 멱등성", () => {
  it("동시 5회 호출해도 GRANT 는 정확히 1건만 생성된다", async () => {
    // fixture: ACTIVE 직원 3명 (회식비 예산 = 3 × 20,000 = 60,000)
    await prisma.user.createMany({
      data: [1, 2, 3].map((i) => ({
        email: `u${i}@decasight.com`,
        name: `사용자${i}`,
        hashedPassword: "x",
        hireDate: new Date("2026-01-01"),
      })),
    });
    const fixedNow = new Date("2026-06-15T03:00:00Z"); // KST 2026-06

    // 동시 진입 — advisory lock 이 직렬화하지 못하면 GRANT 가 2건 이상 생긴다.
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        ensureCurrentMonthCommonGrant("TEAM_DINNER", fixedNow),
      ),
    );

    const grants = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: "2026-06", type: "GRANT" },
    });
    expect(grants).toHaveLength(1); // 정확히 1건
    expect(grants[0].amount).toBe(60000); // 3명 × 20,000
    expect(results.filter((r) => r.created)).toHaveLength(1); // created=true 는 1회뿐
  });
});
