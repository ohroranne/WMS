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
    // 미들웨어에서 보호 라우트 접근 시 호출: 로그인 여부만 판단한다.
    // (역할 기반 차단은 Story 1.3에서 추가)
    authorized({ auth }) {
      return !!auth?.user;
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
