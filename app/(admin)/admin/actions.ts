"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { processMonthlyRollover } from "@/lib/services/rollover-service";

// Story 2.4 — 관리자가 "이번 달 자동 처리" 를 수동 재실행한다.
// 멱등 보호는 서비스가 책임 — SUCCESS 행이 이미 있으면 alreadyProcessed:true 반환.
// 권한은 진입부에서(첫 줄): 직원이 직접 호출 시도해도 requireRole 가 차단.
export async function runMonthlyRolloverNow() {
  await requireRole("ADMIN");
  const result = await processMonthlyRollover();
  revalidatePath("/admin");
  return result;
}
