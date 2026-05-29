import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// 헬스체크는 항상 실시간으로 DB 연결을 확인해야 하므로 캐시하지 않는다.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // 가장 단순한 질의로 DB 연결이 살아있는지만 확인한다.
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { status: "ok", db: "up", time: new Date().toISOString() },
      { status: 200 },
    );
  } catch (error) {
    // 헬스체크는 핵심 운영 가시성 수단이므로, db:down 원인을 로그로 남긴다.
    console.error("[health] DB 연결 확인 실패:", error);
    return NextResponse.json(
      { status: "error", db: "down" },
      { status: 503 },
    );
  }
}
