import { prisma } from "@/lib/db";
import { resolveRolloverYearMonths } from "@/lib/domain/rollover-target";
import { RolloverRerunButton } from "./RolloverRerunButton";

// Story 2.4 — 관리자 홈의 "이번 달 자동 처리 상태" 표시 (서버 컴포넌트).
// - 호출 시점 KST 의 targetYearMonth 결정
// - CronJobLog 의 최신 행 1건(같은 jobType + targetYearMonth) 조회
// - SUCCESS: 정상은 안내가 과하지 않게 한 줄 상태 칩만 표시(상세 지급/이월/소멸 숫자는
//   월말 정산 화면에서 확인 — 홈은 "정상 돌았다"는 안심 신호만).
// - FAILED 또는 없음: 빨간 카드 + [지금 재실행] 버튼 (클라이언트 자식 컴포넌트)
export async function RolloverStatusCard() {
  const { targetYearMonth } = resolveRolloverYearMonths(new Date());
  const latest = await prisma.cronJobLog.findFirst({
    where: { jobType: "MONTHLY_ROLLOVER", targetYearMonth },
    orderBy: { startedAt: "desc" },
    select: { status: true },
  });

  const hasSuccess = latest?.status === "SUCCESS";

  if (hasSuccess) {
    return (
      <p
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"
        aria-label="이번 달 자동 처리 상태"
      >
        <span aria-hidden>✅</span>
        이번 달({targetYearMonth}) 자동 처리 완료
      </p>
    );
  }

  // FAILED 또는 미실행 — 빨간 경고 + 재실행 버튼. 정상(초록 칩)과 달리 즉시 조치가
  // 필요한 알림이라 카드+테두리로 분명히 드러낸다.
  return (
    <section
      className="w-full break-keep rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-center"
      aria-label="이번 달 자동 처리 경고"
    >
      <h3 className="flex items-center justify-center gap-1.5 text-balance text-sm font-semibold text-red-800">
        <span aria-hidden>⚠️</span>
        이번 달({targetYearMonth}) 자동 처리가{" "}
        {latest ? "실패했습니다" : "아직 실행되지 않았습니다"}
      </h3>
      <p className="mt-1.5 text-balance text-xs leading-relaxed text-red-700">
        지금 재실행하면 직원별 잔액·이월·소멸을 즉시 계산합니다. 이미 처리된
        경우 중복 실행은 자동으로 차단됩니다.
      </p>
      <div className="mt-3 flex justify-center">
        <RolloverRerunButton />
      </div>
    </section>
  );
}
