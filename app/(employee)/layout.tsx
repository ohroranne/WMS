import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

// 사원 전용 영역 가드.
// (employee) 그룹의 모든 페이지가 이 레이아웃을 거치므로, 여기서 한 번에 차단한다.
//  - 비로그인 → /login (requireUser 내부)
//  - 관리자   → /admin (역할별 첫 화면 분리)
// 미들웨어 matcher + 액션 첫 줄 requireUser 와 함께 3중 방어.
export default async function EmployeeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  if (user.role === "ADMIN") {
    redirect("/admin");
  }
  return <>{children}</>;
}
