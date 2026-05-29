import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

// 보호 라우트 미들웨어.
// 엣지 런타임에서 돌기 때문에 Prisma·bcrypt 가 없는 authConfig 만으로 초기화한다.
// authConfig.callbacks.authorized 가 false 를 반환하면 자동으로 /login 으로 보낸다.
// (역할 기반 차단은 Story 1.3에서 추가)
export const { auth: middleware } = NextAuth(authConfig);

export const config = {
  // 보호 대상 경로(세션 유무). 새 보호 영역이 생기면 여기에 추가한다.
  // 루트(/)·로그인·/api/auth·정적 파일은 보호하지 않는다.
  // 역할(관리자/사원) 차단은 (admin)/layout.tsx 가 담당한다.
  matcher: ["/dashboard", "/dashboard/:path*", "/admin", "/admin/:path*"],
};
