import { PrismaClient } from "@prisma/client";
import { config } from "@/lib/config";

// PrismaClient 싱글턴.
// 개발 모드에서는 코드가 자동 새로고침될 때마다 새 연결이 생겨 쌓이는 문제가 있다.
// globalThis 에 한 번 만든 인스턴스를 캐싱해 그 누적을 막는다(Next.js 권장 패턴).

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: config.isProduction ? ["error"] : ["error", "warn"],
  });

if (!config.isProduction) {
  globalForPrisma.prisma = prisma;
}
