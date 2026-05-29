import type { Role } from "@prisma/client";

// 역할 권한 검사 (순수 함수).
// 규칙: 관리자(ADMIN)는 사원(EMPLOYEE) 권한을 포함한다.
//  - required=ADMIN    → 사용자도 ADMIN 이어야 통과
//  - required=EMPLOYEE → 로그인한 모든 역할(EMPLOYEE·ADMIN) 통과
export function hasRequiredRole(userRole: Role, required: Role): boolean {
  if (required === "ADMIN") return userRole === "ADMIN";
  return userRole === "EMPLOYEE" || userRole === "ADMIN";
}
