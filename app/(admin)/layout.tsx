import { requireRole } from "@/lib/auth";

// 관리자 전용 영역 가드.
// (admin) 그룹의 모든 페이지가 이 레이아웃을 거치므로, 여기서 한 번에 차단한다.
//  - 비로그인  → /login (requireRole 내부)
//  - 사원      → /dashboard (requireRole 내부)
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireRole("ADMIN");
  return <>{children}</>;
}
