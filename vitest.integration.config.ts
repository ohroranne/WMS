import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "node:path";

// .env.test 를 읽어 (1) 메인 프로세스(globalSetup)·(2) 테스트 워커 양쪽에 DATABASE_URL 주입.
const env = loadEnv("test", process.cwd(), ""); // .env.test 가 .env 보다 우선
process.env.DATABASE_URL = env.DATABASE_URL; // globalSetup(메인 프로세스)용

export default defineConfig({
  test: {
    environment: "node",
    // 통합 테스트는 *.integration.test.ts 접미사로만 식별한다(폴더 기준 아님 — 같은
    // 폴더의 DB 무의존 단위 테스트 files.test.ts 가 섞이지 않게).
    include: ["tests/**/*.integration.test.ts"],
    globalSetup: ["tests/integration/setup/global-setup.ts"],
    setupFiles: ["tests/integration/setup/reset-db.ts"],
    env: { ...env }, // 워커 process.env 에 DATABASE_URL 등 주입 (lib/db.ts 가 읽음)
    fileParallelism: false, // 단일 테스트 DB 공유 → 파일 간 직렬 실행(TRUNCATE 충돌 방지)
    hookTimeout: 30000, // 최초 migrate deploy 여유
  },
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
});
