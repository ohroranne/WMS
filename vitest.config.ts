import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
  // tsconfig 의 "@/*" 경로 별칭을 테스트에서도 동일하게 인식하게 한다.
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
