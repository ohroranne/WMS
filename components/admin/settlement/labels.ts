// 월말 정산 대시보드 컴포넌트 공용 표기·라우팅 (Story 5.2).
// 카테고리 한글 라벨과 "해당 내역으로 이동"(AC5) 링크 대상을 한 곳에 모아 중복을 막는다.

import type { SettlementCategory } from "@/lib/domain/settlement";

export const CATEGORY_LABEL: Record<SettlementCategory, string> = {
  PERSONAL_SNACK: "개인 간식비",
  TEAM_DINNER: "회식비",
  COMMON_WELFARE: "공용 복지비",
};

// 누락·중복 항목에서 "해당 내역으로 이동"(AC5) 시 카테고리별 내역 목록 화면.
// 5.2 는 새 수정·삭제 기능을 만들지 않고 기존 내역 화면/관리자 경로로 데려다준다(D7).
export const CATEGORY_LIST_HREF: Record<SettlementCategory, string> = {
  PERSONAL_SNACK: "/expenses/personal",
  TEAM_DINNER: "/expenses/team-dinner",
  COMMON_WELFARE: "/expenses/common-welfare",
};

// 관리자 직접 수정·삭제(5.1) 진입 — 누락·중복 건 "조치"의 종착지(D7).
export const ADMIN_EDIT_HREF = "/admin/edit-requests";

// 특정 내역을 콕 집어 관리자 수정·삭제 화면으로 보낸다(대상 자동 지정 → 긴 ID 손입력 불필요).
export function adminEditHref(expenseId: string): string {
  return `${ADMIN_EDIT_HREF}?expenseId=${encodeURIComponent(expenseId)}`;
}

export function formatKrw(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function formatKstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
