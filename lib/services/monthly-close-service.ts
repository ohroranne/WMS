// 월 마감(MonthlyClose) 조회·잠금 서비스 (Story 5.3).
// 마감은 "행 한 줄" 상태(MonthlyClose.yearMonth → status)로 기록하고, 변경 액션이
// 진입부에서 assertMonthOpen 으로 이 상태를 보고 차단한다(잔액·예산처럼 단일 출처).
//
// 정합성 규칙(coding-standards "마감 월 보호: 데이터 변경 전 해당 월이 CLOSED 인지 확인"):
//   · assertMonthOpen 은 차단 대상 액션의 권한 체크 직후(또는 변경 트랜잭션 안)에서 호출.
//   · now/Date.now() 는 서비스에서 만들지 않고 액션에서 인자로 받는다(테스트 결정성 — 기존 패턴 답습).

import type { Prisma, CloseStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

// prisma 클라이언트 또는 트랜잭션 핸들 — 둘 다 monthlyClose 델리게이트를 가진다.
// 트랜잭션 내부에서 마감-과-쓰기 사이 경합을 피하려 호출할 수 있게 선택 인자로 받는다.
type Db = Prisma.TransactionClient | typeof prisma;

// 해당 월이 마감(CLOSED)인가. 행이 없으면 OPEN(= false). 마감 차단 판정의 단일 기준.
export async function isMonthClosed(
  yearMonth: string,
  client: Db = prisma,
): Promise<boolean> {
  const row = await client.monthlyClose.findUnique({
    where: { yearMonth },
    select: { status: true },
  });
  return row?.status === "CLOSED";
}

// 마감 월이면 차단(throw). 행이 없으면 통과(= OPEN). 변경 액션 진입부에서 호출.
export async function assertMonthOpen(
  yearMonth: string,
  client: Db = prisma,
): Promise<void> {
  if (await isMonthClosed(yearMonth, client)) {
    throw new AppError(
      "MONTH_CLOSED",
      `${yearMonth}월은 마감되어 변경할 수 없습니다.`,
    );
  }
}

// 월 마감 — MonthlyClose upsert. 없으면 CLOSED 로 생성, 있으면 CLOSED 로 갱신(멱등).
// 이미 CLOSED 라도 중복 마감은 무해(같은 상태로 수렴). now 는 액션에서 전달.
export async function closeMonth(
  adminId: string,
  yearMonth: string,
  now: Date,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.monthlyClose.upsert({
      where: { yearMonth },
      create: {
        yearMonth,
        status: "CLOSED",
        closedById: adminId,
        closedAt: now,
      },
      update: {
        status: "CLOSED",
        closedById: adminId,
        closedAt: now,
      },
    });
  });
}

// 월 마감 해제 — status 를 OPEN 으로 되돌리고 해제 감사 흔적을 남긴다.
// 행이 없으면 무동작(이미 OPEN). updateMany 라 미존재월에도 throw 하지 않는다.
export async function reopenMonth(
  adminId: string,
  yearMonth: string,
  now: Date,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.monthlyClose.updateMany({
      where: { yearMonth },
      data: {
        status: "OPEN",
        reopenedById: adminId,
        reopenedAt: now,
      },
    });
  });
}

export type MonthlyCloseStatus = {
  status: CloseStatus;
  closedAt: Date | null;
  closedByName: string | null;
  reopenedAt: Date | null;
};

// 대시보드 배지용 마감 상태. 행이 없으면 null(= 한 번도 마감한 적 없음 → OPEN).
// closedById 는 soft pointer 라 관리자 이름은 별도 조회로 채운다.
export async function getMonthlyCloseStatus(
  yearMonth: string,
): Promise<MonthlyCloseStatus | null> {
  const row = await prisma.monthlyClose.findUnique({
    where: { yearMonth },
  });
  if (!row) return null;

  let closedByName: string | null = null;
  if (row.closedById) {
    const u = await prisma.user.findUnique({
      where: { id: row.closedById },
      select: { name: true },
    });
    closedByName = u?.name ?? null;
  }

  return {
    status: row.status,
    closedAt: row.closedAt,
    closedByName,
    reopenedAt: row.reopenedAt,
  };
}
