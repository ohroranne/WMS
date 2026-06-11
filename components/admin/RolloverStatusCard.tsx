import { prisma } from "@/lib/db";
import { resolveRolloverYearMonths } from "@/lib/domain/rollover-target";
import { RolloverRerunButton } from "./RolloverRerunButton";

// Story 2.4 — 관리자 홈의 "이번 달 자동 처리 상태" 카드 (서버 컴포넌트).
// - 호출 시점 KST 의 targetYearMonth 결정
// - CronJobLog 의 최신 행 1건(같은 jobType + targetYearMonth) 조회
// - SUCCESS: 회색 카드 + 처리 요약
// - FAILED 또는 없음: 빨간 카드 + [지금 재실행] 버튼 (클라이언트 자식 컴포넌트)
export async function RolloverStatusCard() {
  const { targetYearMonth } = resolveRolloverYearMonths(new Date());
  const latest = await prisma.cronJobLog.findFirst({
    where: { jobType: "MONTHLY_ROLLOVER", targetYearMonth },
    orderBy: { startedAt: "desc" },
    select: { status: true, finishedAt: true, detail: true },
  });

  const hasSuccess = latest?.status === "SUCCESS";

  if (hasSuccess) {
    const detail = (latest.detail ?? {}) as {
      headcount?: number;
      totalGrant?: number;
      totalCarryover?: number;
      totalExpired?: number;
      // Story 3.4 — 공동 예산 요약(옵셔널: 구버전 SUCCESS detail 에는 없음).
      common?: Array<{
        category: "TEAM_DINNER" | "COMMON_WELFARE";
        grant: number;
        carryover: number;
        expired: number;
      }>;
    };
    return (
      <section
        className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-left"
        aria-label="이번 달 자동 처리 상태"
      >
        <h3 className="text-sm font-semibold text-gray-700">
          이번 달({targetYearMonth}) 자동 처리 완료
        </h3>
        <p className="mt-1 text-xs text-gray-600">
          {detail.headcount ?? 0}명 처리 · 지급{" "}
          {(detail.totalGrant ?? 0).toLocaleString("ko-KR")}원 · 이월{" "}
          {(detail.totalCarryover ?? 0).toLocaleString("ko-KR")}원 · 소멸{" "}
          {(detail.totalExpired ?? 0).toLocaleString("ko-KR")}원
        </p>
        {Array.isArray(detail.common) && detail.common.length > 0 && (
          <p className="mt-1 text-xs text-gray-600">
            {detail.common
              .map(
                (c) =>
                  `${c.category === "TEAM_DINNER" ? "회식비" : "공용비"} 지급 ${c.grant.toLocaleString("ko-KR")}원·이월 ${c.carryover.toLocaleString("ko-KR")}원·소멸 ${c.expired.toLocaleString("ko-KR")}원`,
              )
              .join(" / ")}
          </p>
        )}
      </section>
    );
  }

  // FAILED 또는 미실행 — 빨간 경고 + 재실행 버튼
  return (
    <section
      className="rounded-lg border border-red-300 bg-red-50 p-4 text-left"
      aria-label="이번 달 자동 처리 경고"
    >
      <h3 className="text-sm font-semibold text-red-700">
        ⚠ 이번 달({targetYearMonth}) 자동 처리가{" "}
        {latest ? "실패했습니다" : "아직 실행되지 않았습니다"}.
      </h3>
      <p className="mt-1 text-xs text-red-700">
        지금 재실행하면 시스템이 직원별 잔액·이월·소멸을 즉시 계산합니다. 이미
        처리된 경우에는 중복 실행을 자동으로 차단합니다.
      </p>
      <div className="mt-3">
        <RolloverRerunButton />
      </div>
    </section>
  );
}
