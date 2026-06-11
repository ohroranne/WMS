import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import {
  processMonthlyRollover,
  type RolloverDetail,
} from "@/lib/services/rollover-service";
import {
  ensureCurrentMonthCommonGrant,
  getCommonBudgetBalanceKrw,
} from "@/lib/services/common-budget-service";

// Story 3.4 — 회식비·공용비 매월 1일 이월·신규지급·소멸의 실 PostgreSQL 통합 검증.
// 단위 테스트(common-budget.test.ts)가 계산식을 락한다면, 본 파일은 트랜잭션·멱등·
// advisory lock·"입사월 포함(공동) vs 제외(개인)"·박제 headcount 정합성을 락한다.
// processMonthlyRollover 는 auth·files·next/cache 미의존 → mock 없이 실제 트랜잭션 검증.

// KST 2026-07 을 가리키는 고정 시각(target=2026-07, previous=2026-06).
const NOW_JULY = new Date("2026-07-10T03:00:00Z"); // KST 2026-07-10 12:00
const TARGET = "2026-07";
const PREV = "2026-06";

// 입사월이 과거(2026-01)인 ACTIVE 직원 — 개인 간식비 eligible.
const HIRE_OLD = new Date("2026-01-01T00:00:00Z");
// 입사월이 target(2026-07)인 ACTIVE 직원 — 개인 제외, 공동 포함.
const HIRE_JULY = new Date("2026-07-03T03:00:00Z"); // KST 2026-07-03

let userSeq = 0;
async function createUser(opts?: { hireDate?: Date; status?: "ACTIVE" | "INACTIVE" }) {
  userSeq += 1;
  return prisma.user.create({
    data: {
      email: `u${userSeq}@decasight.com`,
      name: `사용자${userSeq}`,
      hashedPassword: "x",
      hireDate: opts?.hireDate ?? HIRE_OLD,
      status: opts?.status ?? "ACTIVE",
    },
  });
}

// 전월(2026-06) 공동 예산 거래내역 시드 — 전월잔액을 임의로 구성한다.
async function seedCommonLedger(
  category: "TEAM_DINNER" | "COMMON_WELFARE",
  rows: Array<{
    type: "GRANT" | "CARRYOVER" | "EXPIRE" | "SPEND";
    amount: number;
    headcountAtGrant?: number;
    yearMonth?: string;
  }>,
) {
  await prisma.commonBudgetLedger.createMany({
    data: rows.map((r) => ({
      category,
      yearMonth: r.yearMonth ?? PREV,
      type: r.type,
      amount: r.amount,
      headcountAtGrant: r.headcountAtGrant ?? null,
    })),
  });
}

function findCommon(detail: RolloverDetail | null, category: string) {
  const row = detail?.common.find((c) => c.category === category);
  if (!row) throw new Error(`detail.common 에 ${category} 가 없습니다.`);
  return row;
}

describe("processMonthlyRollover — 공동 예산(회식비·공용비) 이월·소멸 통합", () => {
  it("케이스 1: 신규 산정·이월 — 인원수는 ACTIVE 전체(입사월 포함), 개인은 입사월 제외", async () => {
    // 전월 잔액 구성: 회식비 60,000 GRANT − 20,000 SPEND = 40,000.
    await seedCommonLedger("TEAM_DINNER", [
      { type: "GRANT", amount: 60_000, headcountAtGrant: 3 },
      { type: "SPEND", amount: -20_000 },
    ]);
    // 공용비 30,000 GRANT − 10,000 SPEND = 20,000.
    await seedCommonLedger("COMMON_WELFARE", [
      { type: "GRANT", amount: 30_000, headcountAtGrant: 3 },
      { type: "SPEND", amount: -10_000 },
    ]);

    // ACTIVE 4명 — 3명은 과거 입사(개인 eligible), 1명은 target 월(2026-07) 입사.
    await createUser();
    await createUser();
    await createUser();
    const julyHire = await createUser({ hireDate: HIRE_JULY });

    const result = await processMonthlyRollover({ now: NOW_JULY });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.alreadyProcessed).toBe(false);

    // (a) 회식비·공용비 GRANT 는 ACTIVE 전체 4명 기준(입사월 직원 포함).
    const tdGrant = await prisma.commonBudgetLedger.findFirst({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "GRANT" },
    });
    expect(tdGrant?.amount).toBe(80_000); // 4 × 20,000
    expect(tdGrant?.headcountAtGrant).toBe(4);
    const cwGrant = await prisma.commonBudgetLedger.findFirst({
      where: { category: "COMMON_WELFARE", yearMonth: TARGET, type: "GRANT" },
    });
    expect(cwGrant?.amount).toBe(40_000); // 4 × 10,000
    expect(cwGrant?.headcountAtGrant).toBe(4);

    // (b) CARRYOVER = max(0, 전월잔액).
    const tdCarry = await prisma.commonBudgetLedger.findFirst({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "CARRYOVER" },
    });
    expect(tdCarry?.amount).toBe(40_000);
    const cwCarry = await prisma.commonBudgetLedger.findFirst({
      where: { category: "COMMON_WELFARE", yearMonth: TARGET, type: "CARRYOVER" },
    });
    expect(cwCarry?.amount).toBe(20_000);

    // (c) 잔액 = newBalance (거래내역 합).
    expect(await getCommonBudgetBalanceKrw("TEAM_DINNER", TARGET)).toBe(120_000); // 40k+80k
    expect(await getCommonBudgetBalanceKrw("COMMON_WELFARE", TARGET)).toBe(60_000); // 20k+40k
    expect(findCommon(result.detail, "TEAM_DINNER").newBalance).toBe(120_000);
    expect(findCommon(result.detail, "COMMON_WELFARE").newBalance).toBe(60_000);
    expect(findCommon(result.detail, "TEAM_DINNER").headcount).toBe(4);

    // 개인 분기 대조: 입사월 직원은 개인 GRANT 대상에서 제외(공동 vs 개인 인원기준 차이).
    const julyPersonal = await prisma.personalLedger.findMany({
      where: { userId: julyHire.id },
    });
    expect(julyPersonal).toHaveLength(0); // 입사월 → 개인 GRANT 없음
    expect(result.detail?.headcount).toBe(3); // 개인 처리 인원 = eligible 3명
  });

  it("케이스 2: 회식비 소멸 — cap(N×40,000) 초과분 EXPIRE, 잔액은 cap 고정", async () => {
    // 전월 회식비 잔액 130,000 (GRANT 60,000 + CARRYOVER 70,000) — cap 근처.
    await seedCommonLedger("TEAM_DINNER", [
      { type: "GRANT", amount: 60_000, headcountAtGrant: 3 },
      { type: "CARRYOVER", amount: 70_000 },
    ]);
    await createUser();
    await createUser();
    await createUser(); // ACTIVE 3명

    const result = await processMonthlyRollover({ now: NOW_JULY });
    expect(result.ok).toBe(true);

    // carryover 130,000 + grant 60,000 = 190,000, cap 120,000 → 70,000 소멸.
    const expires = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "EXPIRE" },
    });
    expect(expires).toHaveLength(1);
    expect(expires[0].amount).toBe(-70_000); // 음수 부호
    expect(await getCommonBudgetBalanceKrw("TEAM_DINNER", TARGET)).toBe(120_000); // 3×40,000
  });

  it("케이스 3: 공용비 무한 누적 — EXPIRE 행 0개, 잔액 = 전월 + N×10,000", async () => {
    // 전월 공용비 잔액 9,030,000 — 회식비라면 대량 소멸할 금액.
    await seedCommonLedger("COMMON_WELFARE", [
      { type: "GRANT", amount: 30_000, headcountAtGrant: 3 },
      { type: "CARRYOVER", amount: 9_000_000 },
    ]);
    await createUser();
    await createUser();
    await createUser(); // ACTIVE 3명

    const result = await processMonthlyRollover({ now: NOW_JULY });
    expect(result.ok).toBe(true);

    const expires = await prisma.commonBudgetLedger.findMany({
      where: { category: "COMMON_WELFARE", yearMonth: TARGET, type: "EXPIRE" },
    });
    expect(expires).toHaveLength(0); // 소멸 한도 없음(규정 5.1조)
    // 9,030,000 + 3×10,000 = 9,060,000.
    expect(await getCommonBudgetBalanceKrw("COMMON_WELFARE", TARGET)).toBe(9_060_000);
  });

  it("케이스 4: ensure 선행 GRANT 멱등 — GRANT 정확히 1건, CARRYOVER 정상, grantAlreadyExisted=true", async () => {
    await seedCommonLedger("TEAM_DINNER", [
      { type: "GRANT", amount: 60_000, headcountAtGrant: 3 },
    ]); // 전월잔액 60,000
    await createUser();
    await createUser();
    await createUser(); // ACTIVE 3명

    // cron 보다 ensure 가 먼저 2026-07 GRANT 를 만든 상황.
    await ensureCurrentMonthCommonGrant("TEAM_DINNER", NOW_JULY);

    const result = await processMonthlyRollover({ now: NOW_JULY });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const grants = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "GRANT" },
    });
    expect(grants).toHaveLength(1); // 중복 GRANT 없음
    const carry = await prisma.commonBudgetLedger.findFirst({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "CARRYOVER" },
    });
    expect(carry?.amount).toBe(60_000); // CARRYOVER 는 정상 생성
    expect(findCommon(result.detail, "TEAM_DINNER").grantAlreadyExisted).toBe(true);
    // 공용비는 ensure 미선행 → false.
    expect(findCommon(result.detail, "COMMON_WELFARE").grantAlreadyExisted).toBe(false);
  });

  it("케이스 4b: ensure 선행 GRANT + 인원 변동 — 박제 headcount 로 cap·EXPIRE 산정(AC9 필수 불변식)", async () => {
    // ACTIVE 3명 상태에서 ensure → GRANT(headcount 3, amount 60,000) 선행 생성.
    await createUser();
    await createUser();
    await createUser();
    await ensureCurrentMonthCommonGrant("TEAM_DINNER", NOW_JULY);

    // 그 뒤 ACTIVE 1명 추가(현재 4명) — cron 시점 인원이 박제 인원과 달라진 상황.
    await createUser();

    // 전월 회식비 잔액 130,000 — cap 근처.
    await seedCommonLedger("TEAM_DINNER", [
      { type: "GRANT", amount: 60_000, headcountAtGrant: 3 },
      { type: "CARRYOVER", amount: 70_000 },
    ]);

    const result = await processMonthlyRollover({ now: NOW_JULY });
    expect(result.ok).toBe(true);

    // (a) GRANT 는 재생성되지 않음 — 여전히 1건·60,000·headcount 3.
    const grants = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "GRANT" },
    });
    expect(grants).toHaveLength(1);
    expect(grants[0].amount).toBe(60_000);
    expect(grants[0].headcountAtGrant).toBe(3);

    // (b) cap·EXPIRE 는 박제 3명 기준: cap 120,000.
    //     carryover 130,000 + grant 60,000 = 190,000 → 70,000 소멸.
    //     (만약 현재 4명으로 계산했다면 cap 160,000 이라 소멸액·잔액이 달라져 실패해야 한다.)
    const expires = await prisma.commonBudgetLedger.findMany({
      where: { category: "TEAM_DINNER", yearMonth: TARGET, type: "EXPIRE" },
    });
    expect(expires).toHaveLength(1);
    expect(expires[0].amount).toBe(-70_000);

    // (c) 잔액 = newBalance(박제 3명 기준) = 3×40,000 = 120,000.
    expect(await getCommonBudgetBalanceKrw("TEAM_DINNER", TARGET)).toBe(120_000);
    expect(findCommon(result.ok ? result.detail : null, "TEAM_DINNER").headcount).toBe(3);
  });

  it("케이스 5: 상위 멱등 — 재실행 시 무행위(행 수 불변)", async () => {
    await seedCommonLedger("TEAM_DINNER", [
      { type: "GRANT", amount: 60_000, headcountAtGrant: 3 },
    ]);
    await createUser();
    await createUser();
    await createUser();

    const first = await processMonthlyRollover({ now: NOW_JULY });
    expect(first.ok).toBe(true);
    const countAfterFirst = await prisma.commonBudgetLedger.count({
      where: { yearMonth: TARGET },
    });

    const second = await processMonthlyRollover({ now: NOW_JULY });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.alreadyProcessed).toBe(true);
    const countAfterSecond = await prisma.commonBudgetLedger.count({
      where: { yearMonth: TARGET },
    });
    expect(countAfterSecond).toBe(countAfterFirst); // 중복 0
  });
});
