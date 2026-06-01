import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { authConfig } from "@/lib/auth.config";
import { config } from "@/lib/config";
import { prisma } from "@/lib/db";
import { isAllowedCompanyEmail } from "@/lib/domain/email";
import { hasRequiredRole } from "@/lib/domain/role";

// 로그인 입력 형식 검증 (서버 경계 재검증 — 클라이언트 검증만 믿지 않는다)
const CredentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// ─── 권한 가드 ───────────────────────────────────────────────
// 모든 보호 서버 컴포넌트/Server Action 의 첫 줄에서 호출한다.
// (아키텍처 원칙: "권한은 진입부에서")

// 로그인 필수. 비로그인이면 /login 으로 보낸다.
export async function requireUser() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return session.user;
}

// 특정 역할 필수. 권한이 부족하면 사원 대시보드로 보낸다.
export async function requireRole(role: Role) {
  const user = await requireUser();
  if (!hasRequiredRole(user.role, role)) redirect("/dashboard");
  return user;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "이메일", type: "email" },
        password: { label: "비밀번호", type: "password" },
      },
      async authorize(credentials) {
        // 1) 입력 형식 검증
        const parsed = CredentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;

        // 2) 회사 도메인 강제 (보안 — 서버 측 재확인). UI 메시지는 서버 액션이 담당.
        if (!isAllowedCompanyEmail(email, config.allowedEmailDomain)) {
          return null;
        }

        // 3) 사용자 조회 (이메일은 소문자로 보관/조회 일관성)
        const user = await prisma.user.findUnique({
          where: { email: email.trim().toLowerCase() },
        });
        // 4) 계정 열거 방지: 미등록/비번오류를 구분하지 않고 동일하게 실패 처리
        if (!user) return null;

        // 5) 비밀번호 대조 (bcrypt)
        const ok = await bcrypt.compare(password, user.hashedPassword);
        if (!ok) return null;

        // 6) 재직 상태 확인(AC4): INACTIVE 는 로그인 거부.
        //    계정 열거 방지를 위해 미등록/비번오류와 동일하게 null 반환(별도 메시지 없음).
        if (user.status !== "ACTIVE") return null;

        // 7) 성공 — 세션 토큰에 실을 최소 정보 반환
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
        };
      },
    }),
  ],
});
