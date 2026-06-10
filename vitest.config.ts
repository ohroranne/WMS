import { defineConfig, configDefaults } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // 통합(DB 의존) 테스트는 *.integration.test.ts 접미사로만 식별하고 기본(빠른 단위)
    // 실행에서 제외한다. 폴더(tests/services/**)가 아니라 접미사로 가르는 이유: 같은
    // 폴더에 DB 무의존 단위 테스트(files.test.ts)가 공존하므로 폴더 제외는 단위
    // 테스트까지 빼버린다. 통합은 vitest.integration.config.ts 로만 실행(npm run test:integration).
    exclude: [...configDefaults.exclude, "tests/**/*.integration.test.ts"],
  },
  // tsconfig 의 "@/*" 경로 별칭을 테스트에서도 동일하게 인식하게 한다.
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
