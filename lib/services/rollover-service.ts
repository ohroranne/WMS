import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  PERSONAL_CAP_KRW,
  rolloverPersonalSnack,
} from "@/lib/domain/personal-snack";
import {
  isEligibleForRollover,
  resolveRolloverYearMonths,
} from "@/lib/domain/rollover-target";
import {
  computeCommonBudgetBalance,
  rolloverCommonBudget,
  TEAM_DINNER_CAP_PER_HEAD,
  type CommonBudgetCategory,
} from "@/lib/domain/common-budget";

// Story 2.4 — 매월 1일 자동 처리(개인 간식비 분기).
// 멱등 + 트랜잭션. 호출자: /api/cron/monthly-rollover (cron) · 관리자 재실행 액션.
//
// 멱등 보호 절차:
//   1) 같은 targetYearMonth 의 SUCCESS 행이 이미 있으면 → { ok:true, alreadyProcessed:true }
//   2) 진행 중 RUNNING 행이 있고 startedAt + 5분 > now 면 → { ok:false, code:"IN_PROGRESS" }
//   3) FAILED 또는 stale RUNNING(>5분) 이면 새로 처리 진행.
//
// 트랜잭션 경계 — RUNNING 행은 의도적으로 트랜잭션 밖:
//   RUNNING 을 트랜잭션 내부에서 생성하면 트랜잭션 롤백 시 그 행도 함께 사라져
//   "실패 기록 자체가 없음" 상태가 되어 NFR8 위배. → RUNNING 은 트랜잭션 밖 단발 insert,
//   SUCCESS 마킹은 트랜잭션 내부 update(같이 커밋), FAILED 마킹은 catch 밖 별도 update.

// Story 3.4 — 회식비·공용비 한 카테고리의 매월 1일 처리 결과(상태 카드·감사용).
export type CommonRolloverDetail = {
  category: "TEAM_DINNER" | "COMMON_WELFARE";
  previousBalance: number;
  carryover: number;
  grant: number;
  expired: number;
  newBalance: number;
  headcount: number;
  grantAlreadyExisted: boolean; // ensure 가 먼저 GRANT 를 만들어 둔 경우 true(GRANT 재생성 안 함)
};

export type RolloverDetail = {
  targetYearMonth: string;
  previousYearMonth: string;
  headcount: number;
  totalCarryover: number;
  totalGrant: number;
  totalExpired: number;
  perUser: ReadonlyArray<{
    userId: string;
    name: string;
    previousBalance: number;
    carryover: number;
    grant: number;
    expired: number;
    newBalance: number;
  }>;
  common: ReadonlyArray<CommonRolloverDetail>; // [회식비, 공용비] — Story 3.4
};

export type RolloverResult =
  | { ok: true; alreadyProcessed: false; detail: RolloverDetail }
  | { ok: true; alreadyProcessed: true; detail: RolloverDetail | null }
  | { ok: false; code: "IN_PROGRESS" | "INTERNAL_ERROR"; message: string };

const STALE_RUNNING_MS = 5 * 60 * 1000; // 5 분

export async function processMonthlyRollover(input?: {
  now?: Date;
}): Promise<RolloverResult> {
  const now = input?.now ?? new Date();
  const { targetYearMonth, previousYearMonth } = resolveRolloverYearMonths(now);

  // 1) SUCCESS 행이 이미 있으면 이미 처리됨 — 멱등.
  const existing = await prisma.cronJobLog.findFirst({
    where: { jobType: "MONTHLY_ROLLOVER", targetYearMonth },
    orderBy: { startedAt: "desc" },
  });
  if (existing?.status === "SUCCESS") {
    return {
      ok: true,
      alreadyProcessed: true,
      detail: (existing.detail as unknown as RolloverDetail) ?? null,
    };
  }
  if (existing?.status === "RUNNING") {
    const startedAt = existing.startedAt.getTime();
    if (now.getTime() - startedAt < STALE_RUNNING_MS) {
      return {
        ok: false,
        code: "IN_PROGRESS",
        message:
          "이미 처리 중인 작업이 있습니다. 잠시 후 다시 시도해 주세요.",
      };
    }
    // stale RUNNING(>5분) — FAILED 로 정정한 뒤 진행.
    await prisma.cronJobLog.update({
      where: { id: existing.id },
      data: { status: "FAILED", finishedAt: now },
    });
  }

  // 2) 새 RUNNING 행 insert (트랜잭션 밖 — 실패 기록 보장)
  const runningLog = await prisma.cronJobLog.create({
    data: {
      jobType: "MONTHLY_ROLLOVER",
      targetYearMonth,
      status: "RUNNING",
    },
    select: { id: true },
  });

  try {
    // 3) 대상 직원 식별 — ACTIVE + hireDate KST yearMonth < targetYearMonth
    const allActive = await prisma.user.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, name: true, hireDate: true, status: true },
      orderBy: { hireDate: "asc" },
    });
    const eligible = allActive.filter((u) =>
      isEligibleForRollover({
        hireDate: u.hireDate,
        status: u.status,
        targetYearMonth,
      }),
    );

    // 4) 각 직원의 previousMonth 잔액 산정 → 5) CARRYOVER/GRANT/EXPIRE 행 생성
    //    → 6) CronJobLog SUCCESS update. 모두 같은 트랜잭션 안.
    const detail = await prisma.$transaction(async (tx) => {
      const perUser: Array<{
        userId: string;
        name: string;
        previousBalance: number;
        carryover: number;
        grant: number;
        expired: number;
        newBalance: number;
      }> = [];
      let totalCarryover = 0;
      let totalGrant = 0;
      let totalExpired = 0;

      for (const u of eligible) {
        const previousEntries = await tx.personalLedger.findMany({
          where: { userId: u.id, yearMonth: previousYearMonth },
          select: { amount: true },
        });
        const previousBalance = previousEntries.reduce(
          (sum, e) => sum + e.amount,
          0,
        );

        const { carryover, grant, expired, newBalance } =
          rolloverPersonalSnack({ previousBalance });

        // CARRYOVER (0 이면 행 생성 안 함)
        if (carryover > 0) {
          await tx.personalLedger.create({
            data: {
              userId: u.id,
              yearMonth: targetYearMonth,
              type: "CARRYOVER",
              amount: carryover,
              memo: `${previousYearMonth} 미사용 잔액 이월`,
            },
          });
        }
        // GRANT (항상 +20,000)
        await tx.personalLedger.create({
          data: {
            userId: u.id,
            yearMonth: targetYearMonth,
            type: "GRANT",
            amount: grant,
            memo: "매월 1일 정기 지급",
          },
        });
        // EXPIRE (0 이면 행 생성 안 함, 음수 부호 — data-models.md L72)
        if (expired > 0) {
          await tx.personalLedger.create({
            data: {
              userId: u.id,
              yearMonth: targetYearMonth,
              type: "EXPIRE",
              amount: -expired,
              memo: `누적 한도(${PERSONAL_CAP_KRW.toLocaleString("ko-KR")}원) 초과 소멸`,
            },
          });
        }

        perUser.push({
          userId: u.id,
          name: u.name,
          previousBalance,
          carryover,
          grant,
          expired,
          newBalance,
        });
        totalCarryover += carryover;
        totalGrant += grant;
        totalExpired += expired;
      }

      // Story 3.4 — 회식비·공용 복지비 공동 예산 처리(같은 트랜잭션 tx).
      // 공동 예산은 입사월 직원도 인원에 포함하므로(규정 7.1조) 개인용 eligible.length 가
      // 아니라 ACTIVE 전체 인원(allActive.length)을 쓴다(AC1). 어느 카테고리가 실패해도
      // 개인 분기까지 전체 롤백되어 부분 처리로 인한 잔액 불일치를 방지한다(AC4c).
      const commonHeadcount = allActive.length;
      const common: CommonRolloverDetail[] = [];
      for (const category of ["TEAM_DINNER", "COMMON_WELFARE"] as const) {
        common.push(
          await processCommonRollover(tx, {
            category,
            targetYearMonth,
            previousYearMonth,
            headcount: commonHeadcount,
          }),
        );
      }

      // 6) CronJobLog → SUCCESS 로 마무리(같은 트랜잭션)
      const finalDetail: RolloverDetail = {
        targetYearMonth,
        previousYearMonth,
        headcount: eligible.length,
        totalCarryover,
        totalGrant,
        totalExpired,
        perUser,
        common,
      };
      await tx.cronJobLog.update({
        where: { id: runningLog.id },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
          detail: finalDetail as unknown as Prisma.InputJsonValue,
        },
      });
      return finalDetail;
    });

    return { ok: true, alreadyProcessed: false, detail };
  } catch (error) {
    // 트랜잭션 실패 — 자동 롤백되어 PersonalLedger 행도 모두 사라짐.
    // RUNNING 행은 트랜잭션 밖에서 만들었으므로 별도 update 로 FAILED 마킹.
    await prisma.cronJobLog
      .update({
        where: { id: runningLog.id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          detail: {
            error: error instanceof Error ? error.message : String(error),
          },
        },
      })
      .catch(() => {
        // FAILED 마킹 자체도 실패하면 서버 로그만 남기고 원래 예외 정보 보존
        console.error("[rollover] FAILED 마킹 실패:", error);
      });
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "자동 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
}

// Story 3.4 — 회식비/공용비 한 카테고리의 매월 1일 이월·신규지급·소멸 처리.
// 상위 processMonthlyRollover 의 트랜잭션 클라이언트(tx)를 받아 같은 트랜잭션에서 동작한다.
// (개인 분기와 함께 커밋/롤백 — 부분 처리로 인한 잔액 불일치 방지, AC4c·8.)
//
// 멱등(AC9): ensure(페이지 첫 진입 fallback)가 cron 보다 먼저 같은 달 GRANT 를 만들 수
//   있으므로, GRANT 존재를 확인해 (i) 없으면 CARRYOVER+GRANT+EXPIRE, (ii) 있으면 GRANT 는
//   재생성하지 않고 CARRYOVER+EXPIRE 만 기록한다(GRANT 1행 불변식). 동시 생성 race 는
//   ensure 와 동일한 advisory lock 키로 직렬화한다.
async function processCommonRollover(
  tx: Prisma.TransactionClient,
  args: {
    category: CommonBudgetCategory;
    targetYearMonth: string;
    previousYearMonth: string;
    headcount: number;
  },
): Promise<CommonRolloverDetail> {
  const { category, targetYearMonth, previousYearMonth, headcount } = args;

  // 1) advisory lock — ensure(common-budget-service)와 동일 키·함수로 직렬화.
  //    트랜잭션 종료 시 자동 해제(xact_lock).
  const lockKey = `common-grant:${category}:${targetYearMonth}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

  // 2) 전월잔액 = 전월 같은 category 의 CommonBudgetLedger amount 합(부호 있음).
  const previousEntries = await tx.commonBudgetLedger.findMany({
    where: { category, yearMonth: previousYearMonth },
    select: { amount: true },
  });
  const previousBalance = computeCommonBudgetBalance(previousEntries).balanceKrw;

  // 3) GRANT 존재 확인(lock 획득 후 재검증) — ensure 가 먼저 만들었을 수 있음.
  const grantRow = await tx.commonBudgetLedger.findFirst({
    where: { category, yearMonth: targetYearMonth, type: "GRANT" },
  });

  // 4) (필수 불변식, AC9) GRANT 가 이미 있으면 cap·EXPIRE 를 "박제 headcount" 기준으로 산정.
  //    GRANT 행은 재생성하지 않아 grant 금액이 ensure 시점 인원으로 박제돼 있으므로,
  //    cron 시점 인원이 달라졌어도(누락→재실행 사이 입·퇴사) 박제 인원으로 계산해야
  //    getCommonBudgetBalanceKrw === newBalance(AC4a)가 성립한다.
  const effectiveHeadcount = grantRow
    ? (grantRow.headcountAtGrant ??
        (() => {
          throw new Error(
            `GRANT 행 headcountAtGrant null (category=${category}, ym=${targetYearMonth})`,
          );
        })())
    : headcount;

  // 5) 도메인 순수 함수로 산정 — 서비스 인라인 계산 금지.
  const { carryover, grant, expired, newBalance } = rolloverCommonBudget({
    category,
    previousBalance,
    headcount: effectiveHeadcount,
  });

  // 6) CARRYOVER (carryover > 0 일 때만 — 0 이면 행 생성 안 함).
  if (carryover > 0) {
    await tx.commonBudgetLedger.create({
      data: {
        category,
        yearMonth: targetYearMonth,
        type: "CARRYOVER",
        amount: carryover,
        headcountAtGrant: null,
        memo: `${previousYearMonth} 미사용 잔액 이월`,
      },
    });
  }

  // 7) GRANT — grantRow 가 없을 때만 생성(GRANT 1행 불변식). headcountAtGrant 박제.
  if (!grantRow) {
    await tx.commonBudgetLedger.create({
      data: {
        category,
        yearMonth: targetYearMonth,
        type: "GRANT",
        amount: grant,
        headcountAtGrant: effectiveHeadcount,
        memo: `${targetYearMonth} 매월 1일 정기 산정`,
      },
    });
  }

  // 8) EXPIRE (expired > 0, 회식비만 가능 — 음수 부호). 공용비는 항상 0 이라 행 생성 안 됨.
  if (expired > 0) {
    await tx.commonBudgetLedger.create({
      data: {
        category,
        yearMonth: targetYearMonth,
        type: "EXPIRE",
        amount: -expired,
        headcountAtGrant: null,
        memo: `누적 한도(인당 ${TEAM_DINNER_CAP_PER_HEAD.toLocaleString("ko-KR")}원) 초과 소멸`,
      },
    });
  }

  return {
    category,
    previousBalance,
    carryover,
    grant,
    expired,
    newBalance,
    headcount: effectiveHeadcount,
    grantAlreadyExisted: grantRow != null,
  };
}
