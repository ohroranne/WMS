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

      // TODO(Story 3.4): 회식비·공용 복지비 공동 예산 처리 분기를 같은 트랜잭션에서 호출.
      //   예) await processCommonRollover(tx, targetYearMonth, previousYearMonth, eligible.length)
      //   AC6 의 "확장 가능한 구조" 약속. 본 스토리는 개인 분기만 구현하고 자리만 남긴다.

      // 6) CronJobLog → SUCCESS 로 마무리(같은 트랜잭션)
      const finalDetail: RolloverDetail = {
        targetYearMonth,
        previousYearMonth,
        headcount: eligible.length,
        totalCarryover,
        totalGrant,
        totalExpired,
        perUser,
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
