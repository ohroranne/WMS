"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import {
  closeMonth as closeMonthService,
  reopenMonth as reopenMonthService,
} from "@/lib/services/monthly-close-service";

// ─── Story 5.3: 월 마감/해제 Server Actions (AC1·AC6) ──────────────────────
// 정산 대시보드의 "마감"·"마감 해제" 버튼이 호출한다. 3중 방어의 액션 레이어로
// 첫 줄 requireRole("ADMIN"). 시각(now)은 액션에서 만들어 서비스에 넘긴다(순수성).
// 마감 전 경고(미해결 건) 집계는 page.tsx 가 getSettlementData + PENDING 요청 수로 구성한다.

export type MonthCloseState = { ok: boolean; message?: string };

// "YYYY-MM" 정규식 — 5.2 page.tsx 의 YM_RE 와 동일(01~12 만 허용).
const YearMonthInput = z.object({
  yearMonth: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "월 형식이 올바르지 않습니다(YYYY-MM)."),
});

export async function closeMonth(
  _prev: MonthCloseState,
  formData: FormData,
): Promise<MonthCloseState> {
  const admin = await requireRole("ADMIN");

  const parsed = YearMonthInput.safeParse({
    yearMonth: formData.get("yearMonth") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { yearMonth } = parsed.data;

  try {
    await closeMonthService(admin.id, yearMonth, new Date());
  } catch (error) {
    console.error("[closeMonth] 실패:", error);
    return {
      ok: false,
      message: "마감 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }

  revalidatePath("/admin/settlement");
  return { ok: true, message: `${yearMonth}월을 마감했습니다.` };
}

export async function reopenMonth(
  _prev: MonthCloseState,
  formData: FormData,
): Promise<MonthCloseState> {
  const admin = await requireRole("ADMIN");

  const parsed = YearMonthInput.safeParse({
    yearMonth: formData.get("yearMonth") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.",
    };
  }
  const { yearMonth } = parsed.data;

  try {
    await reopenMonthService(admin.id, yearMonth, new Date());
  } catch (error) {
    console.error("[reopenMonth] 실패:", error);
    return {
      ok: false,
      message: "마감 해제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }

  revalidatePath("/admin/settlement");
  return { ok: true, message: `${yearMonth}월 마감을 해제했습니다.` };
}
