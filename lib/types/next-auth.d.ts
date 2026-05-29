// next-auth 세션/토큰 타입 보강.
// 기본 세션에는 id·role 이 없으므로, 우리 User 모델 기준으로 타입을 넓힌다.
import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      mustChangePassword: boolean;
    } & DefaultSession["user"];
  }

  // Credentials authorize 가 반환하는 사용자 형태
  interface User {
    role: Role;
    mustChangePassword: boolean;
  }
}

// JWT 인터페이스는 @auth/core/jwt 에 선언되어 있고 next-auth/jwt 는 이를 재노출만 한다.
// 따라서 병합(augmentation)은 원본 모듈을 직접 대상으로 해야 한다.
declare module "@auth/core/jwt" {
  interface JWT {
    id: string;
    role: Role;
    mustChangePassword: boolean;
  }
}
