import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

// 전체 통합 실행 전 1회: 테스트 DB(welfare_test) 멱등 생성 + 커밋된 마이그레이션 적용.
export default async function globalSetup() {
  const testUrl = process.env.DATABASE_URL!; // .../welfare_test

  // (1) maintenance 연결(기본 welfare DB)로 welfare_test 를 멱등 생성.
  //     CREATE DATABASE 는 트랜잭션 밖에서만 가능 → $executeRawUnsafe 사용.
  const maintenanceUrl = testUrl.replace(/\/welfare_test(\?|$)/, "/welfare$1");
  const admin = new PrismaClient({ datasourceUrl: maintenanceUrl });
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "welfare_test"`);
  } catch (e: unknown) {
    // 이미 존재(Postgres 42P04)면 무시. 그 외에는 throw.
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.includes("already exists") && !msg.includes("42P04")) throw e;
  } finally {
    await admin.$disconnect();
  }

  // (2) 커밋된 마이그레이션 전체를 welfare_test 에 적용(프롬프트 없는 deploy).
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testUrl },
  });
}
