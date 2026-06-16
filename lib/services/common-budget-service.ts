// 회식비·공용 복지비 공동 예산 서비스 (Story 3.1).
// 트랜잭션·오케스트레이션 레이어 — 순수 계산은 lib/domain/common-budget.ts 가 담당.
// 본 스토리 책임: "페이지 첫 진입 시 멱등 GRANT 자동 생성" + "카드 표시용 통합 조회".
// 매월 1일 자동 처리(이월·소멸)는 Story 3.4 가 본 파일의 함수를 호출해 채운다.

import { prisma } from "@/lib/db";
import { toYearMonthKst } from "@/lib/domain/expense";
import {
  computeCommonGrant,
  computeCommonBudgetBalance,
  TEAM_DINNER_GRANT_PER_HEAD,
  COMMON_WELFARE_GRANT_PER_HEAD,
  type CommonBudgetCategory,
} from "@/lib/domain/common-budget";

// 현재 달(KST) GRANT 가 없으면 멱등하게 1건 생성한다.
// 시스템 첫 도입·달 전환 직후의 빈 상태 보호 — Story 3.4(매월 1일 자동 처리) 도착 전 fallback.
// race 보호: PostgreSQL advisory lock(pg_advisory_xact_lock)으로 같은 category·yearMonth 의
// 동시 GRANT 생성을 직렬화한다. Read Committed 격리만으로는 두 트랜잭션이 동시에
// findFirst===null 을 보고 둘 다 INSERT 가 통과할 수 있으므로 advisory lock 이 필수.
export async function ensureCurrentMonthCommonGrant(
  category: CommonBudgetCategory,
  now?: Date,
): Promise<{ created: boolean; headcount: number; grantAmount: number }> {
  const yearMonth = toYearMonthKst(now ?? new Date());

  // 마감 월 차단은 등록 액션 진입부의 assertMonthOpen 이 담당한다(Story 5.3, 단일 출처).
  // 여기(GRANT 생성)는 cron 자동 지급도 호출하므로 별도 차단 로직을 두지 않는다.

  // 1차 조회(트랜잭션·락 밖) — 이미 있으면 트랜잭션·락 진입 비용 절감.
  const existing = await prisma.commonBudgetLedger.findFirst({
    where: { category, yearMonth, type: "GRANT" },
  });
  if (existing) {
    if (existing.headcountAtGrant == null) {
      throw new Error(
        `GRANT 행의 headcountAtGrant 가 null 입니다. (category=${category}, yearMonth=${yearMonth})`,
      );
    }
    return {
      created: false,
      headcount: existing.headcountAtGrant,
      grantAmount: existing.amount,
    };
  }

  return prisma.$transaction(async (tx) => {
    // (i) advisory lock 획득 — 같은 키로 진입한 두 번째 트랜잭션은 첫 번째가
    //     커밋/롤백할 때까지 대기. 트랜잭션 종료 시 자동 해제(xact_lock).
    const lockKey = `common-grant:${category}:${yearMonth}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

    // (ii) race 재검증 — lock 획득 후 다시 조회. 동시 진입한 첫 번째가 이미
    //      GRANT 를 만들고 커밋했다면 여기서 발견되어 중복 생성을 막는다.
    const inLock = await tx.commonBudgetLedger.findFirst({
      where: { category, yearMonth, type: "GRANT" },
    });
    if (inLock) {
      if (inLock.headcountAtGrant == null) {
        throw new Error(
          `GRANT 행의 headcountAtGrant 가 null 입니다. (category=${category}, yearMonth=${yearMonth})`,
        );
      }
      return {
        created: false,
        headcount: inLock.headcountAtGrant,
        grantAmount: inLock.amount,
      };
    }

    // (iii) 산정 시점 ACTIVE 인원. 회식비·공용비는 입사월 인원도 포함
    //       (개인 간식비의 isEligibleForRollover 기준과 다름).
    const headcount = await tx.user.count({ where: { status: "ACTIVE" } });

    // (iv) 도메인 함수로 산정 — 화면·서비스에 인라인 곱셈 금지.
    const grantAmount = computeCommonGrant({ category, headcount });

    // (v) GRANT 행 기록. headcountAtGrant 박제 — 산정의 결정성·감사 추적성.
    await tx.commonBudgetLedger.create({
      data: {
        category,
        yearMonth,
        type: "GRANT",
        amount: grantAmount,
        headcountAtGrant: headcount,
        memo: `${yearMonth} 최초 진입 시 자동 산정 (Story 3.4 도착 전 fallback)`,
      },
    });

    return { created: true, headcount, grantAmount };
  });
}

// 카드 1장 표시용 통합 조회. 내부에서 ensure(첫 진입 보호) → ledger 합 → grant 행 정보.
export async function getCommonBudgetSummary(
  category: CommonBudgetCategory,
  now?: Date,
): Promise<{
  category: CommonBudgetCategory;
  yearMonth: string;
  grantAmount: number;
  headcount: number;
  balanceKrw: number;
  perHeadKrw: number;
}> {
  // 시각을 1회만 고정 — ensure 와 yearMonth 산출이 같은 기준 시각을 쓰게 한다(REL-001).
  // now 미지정 시 new Date() 를 두 번 읽으면 KST 월 경계(매월 1일 00:00) sub-second 윈도에서
  // ensure 는 이전 달 GRANT 를 보장하고 후속 조회는 새 달 yearMonth 로 grantRow 를 못 찾아
  // invariant Error(500) 가 날 수 있다. 한 번 고정해 그 레이스를 제거.
  const at = now ?? new Date();

  await ensureCurrentMonthCommonGrant(category, at);

  const yearMonth = toYearMonthKst(at);

  // 잔액 = 해당 category·yearMonth 의 모든 행 amount 합 (잔액 컬럼 직접 보관 금지).
  const entries = await prisma.commonBudgetLedger.findMany({
    where: { category, yearMonth },
    select: { amount: true },
  });
  const { balanceKrw } = computeCommonBudgetBalance(entries);

  // 앞에서 ensure 했으므로 GRANT 행은 반드시 존재.
  const grantRow = await prisma.commonBudgetLedger.findFirst({
    where: { category, yearMonth, type: "GRANT" },
    select: { amount: true, headcountAtGrant: true },
  });
  // invariant 보호 — ?? 0 fallback 금지(0명 표시로 오류가 은폐되지 않게).
  if (!grantRow || grantRow.headcountAtGrant == null) {
    throw new Error(
      `GRANT 행을 찾을 수 없거나 headcountAtGrant 가 null 입니다. (category=${category}, yearMonth=${yearMonth})`,
    );
  }

  const perHeadKrw =
    category === "TEAM_DINNER"
      ? TEAM_DINNER_GRANT_PER_HEAD
      : COMMON_WELFARE_GRANT_PER_HEAD;

  return {
    category,
    yearMonth,
    grantAmount: grantRow.amount,
    headcount: grantRow.headcountAtGrant,
    balanceKrw,
    perHeadKrw,
  };
}

// 특정 category·yearMonth 의 가용 예산(거래내역 합). 회식비 등록 시 초과 경고 판정용(Story 3.2).
// getCommonBudgetSummary 와 달리 GRANT 를 ensure 하지 않는다(읽기 전용) — 호출 측에서
// 필요 시 ensure 를 먼저 한다(등록 액션이 ensureCurrentMonthCommonGrant 로 먼저 보장).
export async function getCommonBudgetBalanceKrw(
  category: CommonBudgetCategory,
  yearMonth: string,
): Promise<number> {
  const entries = await prisma.commonBudgetLedger.findMany({
    where: { category, yearMonth },
    select: { amount: true },
  });
  return computeCommonBudgetBalance(entries).balanceKrw;
}
