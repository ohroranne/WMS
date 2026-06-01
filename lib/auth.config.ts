import type { NextAuthConfig } from "next-auth";

// ─────────────────────────────────────────────────────────────
// 엣지(Edge) 런타임에서도 안전한 인증 설정.
//  - middleware.ts 는 엣지에서 돌기 때문에 Prisma·bcrypt 같은 Node 전용 코드를
//    여기에 두면 안 된다. providers 는 비워두고(실제 Credentials 는 lib/auth.ts),
//    이 파일에는 페이지 경로·세션 전략·콜백만 둔다.
// ─────────────────────────────────────────────────────────────

export const authConfig = {
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  providers: [], // 실제 provider 는 lib/auth.ts 에서 주입
  callbacks: {
    // 미들웨어에서 보호 라우트 접근 시 호출.
    //  - 비로그인 → false (NextAuth 기본 동작: /login 으로 리다이렉트)
    //  - 로그인 + mustChangePassword=true + 경로가 /change-password 가 아님
    //    → /change-password 로 강제 이동 (Story 1.4 AC3, 엣지 안전·DB 미접근)
    //  - 그 외 → true
    //
    // 주의(매우 중요): mustChangePassword 흐름에서 false 를 돌리면 NextAuth 가
    // /login 으로 보내 AC3 가 깨진다. 반드시 Response.redirect 객체를 반환한다.
    authorized({ auth, request }) {
      if (!auth?.user) return false;

      const mustChange = auth.user.mustChangePassword === true;
      const pathname = request.nextUrl.pathname;

      if (mustChange && pathname !== "/change-password") {
        return Response.redirect(new URL("/change-password", request.nextUrl));
      }

      return true;
    },
    // 로그인 시 사용자 정보를 토큰에 싣는다.
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
        token.mustChangePassword = user.mustChangePassword;
      }
      return token;
    },
    // 토큰의 값을 세션(서버/클라이언트에서 읽는 객체)에 노출한다.
    session({ session, token }) {
      session.user.id = token.id;
      session.user.role = token.role;
      session.user.mustChangePassword = token.mustChangePassword;
      return session;
    },
  },
} satisfies NextAuthConfig;
