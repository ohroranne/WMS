import { describe, it, expect } from "vitest";
import { hasRequiredRole } from "@/lib/domain/role";

describe("hasRequiredRole — 역할 권한 검사", () => {
  it("관리자는 관리자 전용을 통과한다", () => {
    expect(hasRequiredRole("ADMIN", "ADMIN")).toBe(true);
  });

  it("사원은 관리자 전용에서 차단된다", () => {
    expect(hasRequiredRole("EMPLOYEE", "ADMIN")).toBe(false);
  });

  it("사원은 사원 영역을 통과한다", () => {
    expect(hasRequiredRole("EMPLOYEE", "EMPLOYEE")).toBe(true);
  });

  it("관리자는 사원 영역도 통과한다(권한 포함)", () => {
    expect(hasRequiredRole("ADMIN", "EMPLOYEE")).toBe(true);
  });
});
