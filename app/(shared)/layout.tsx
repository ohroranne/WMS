import { requireUser } from "@/lib/auth";

// Story 3.1 — 직원·관리자가 모두 접근 가능한 공유 라우트 그룹.
// (employee) layout 은 admin 을 /admin 으로 강제 리다이렉트하므로,
// 공유 조회 화면(공동 예산 등)은 이 그룹에 둔다.
// 권한: requireUser() 만(역할 분기 없음). 미들웨어 + 페이지 진입부와 3중 방어.
export default async function SharedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireUser();
  return <>{children}</>;
}
