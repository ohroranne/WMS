import { beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/db";

// 각 테스트 직전 전체 테이블 TRUNCATE 로 결정적 초기 상태를 만든다.
// FK 순서 무관하게 한 번에 비우기 위해 CASCADE. 모든 도메인 테이블 나열(스키마 확장 시 추가).
// 주의: prisma/schema.prisma 에 model 을 추가하면 이 목록에도 반드시 추가할 것(누락 시 그 테이블만 격리 안 됨).
const TABLES = [
  "MonthlyClose",
  "EditRequest",
  "ExpenseAttendee",
  "Attachment",
  "Expense",
  "PersonalLedger",
  "PurchaseRequest",
  "PurchaseBatch",
  "ScheduleConfig",
  "CommonBudgetLedger",
  "CronJobLog",
  "User",
];

beforeEach(async () => {
  const list = TABLES.map((t) => `"${t}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
});

afterAll(async () => {
  await prisma.$disconnect();
});
