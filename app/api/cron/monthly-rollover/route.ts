import { NextRequest, NextResponse } from "next/server";
import { config } from "@/lib/config";
import { processMonthlyRollover } from "@/lib/services/rollover-service";

// Story 2.4 — cron 외부 호출 전용 라우트. 캐시 금지.
export const dynamic = "force-dynamic";

// POST /api/cron/monthly-rollover
// 헤더: Authorization: Bearer <CRON_SECRET>  또는  X-Cron-Secret: <CRON_SECRET>
//   (운영 환경의 cron 도구에 따라 둘 다 인정 — 둘 다 미일치 시 401)
//
// 응답:
//   200 — { ok: true, alreadyProcessed: false, detail: {...} } : 정상 처리
//   409 — { ok: true, alreadyProcessed: true,  detail: {...} } : 이미 처리됨(멱등)
//   401 — { ok: false, code: "UNAUTHORIZED" } : 비밀키 불일치
//   500 — { ok: false, code: "MISCONFIGURED" } : CRON_SECRET 미설정 (운영 사고 가시화)
//   503 — { ok: false, code: "IN_PROGRESS" }   : 진행 중인 처리 있음
//   500 — { ok: false, code: "INTERNAL_ERROR" } : 처리 실패
export async function POST(req: NextRequest) {
  // 1) 비밀키 검증 — Authorization Bearer 또는 X-Cron-Secret 헤더
  const provided =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")?.trim() ??
    req.headers.get("x-cron-secret")?.trim() ??
    "";
  const expected = config.cronSecret.trim();
  if (expected.length === 0) {
    // CRON_SECRET 미설정 = 운영 사고. 어떤 호출도 받지 않는다. 401 과 분리해
    // 운영자가 "비밀키 미설정" vs "비밀키 오답" 을 구분할 수 있게 한다.
    return NextResponse.json(
      {
        ok: false,
        code: "MISCONFIGURED",
        message: "CRON_SECRET 이 설정되지 않았습니다.",
      },
      { status: 500 },
    );
  }
  if (provided.length === 0 || provided !== expected) {
    return NextResponse.json(
      { ok: false, code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  // 2) 멱등·트랜잭션 처리는 서비스가 책임.
  const result = await processMonthlyRollover();

  if (!result.ok) {
    if (result.code === "IN_PROGRESS") {
      return NextResponse.json(result, { status: 503 });
    }
    return NextResponse.json(result, { status: 500 });
  }
  if (result.alreadyProcessed) {
    return NextResponse.json(result, { status: 409 });
  }
  return NextResponse.json(result, { status: 200 });
}
