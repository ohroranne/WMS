import { describe, it, expect } from "vitest";
import { isAllowedCompanyEmail } from "@/lib/domain/email";

const DOMAIN = "decasight.com";

describe("isAllowedCompanyEmail — 회사 이메일 도메인 검증 (AC2)", () => {
  it("회사 도메인은 허용한다", () => {
    expect(isAllowedCompanyEmail("user@decasight.com", DOMAIN)).toBe(true);
  });

  it("대소문자·공백은 무시하고 허용한다", () => {
    expect(isAllowedCompanyEmail("  User@Decasight.COM  ", DOMAIN)).toBe(true);
  });

  it("다른 도메인은 거부한다", () => {
    expect(isAllowedCompanyEmail("user@gmail.com", DOMAIN)).toBe(false);
  });

  it("서브도메인은 거부한다(정확히 일치만)", () => {
    expect(isAllowedCompanyEmail("user@sub.decasight.com", DOMAIN)).toBe(false);
  });

  it("도메인 일부만 같은 위장 주소는 거부한다", () => {
    expect(isAllowedCompanyEmail("user@notdecasight.com", DOMAIN)).toBe(false);
    expect(isAllowedCompanyEmail("user@decasight.com.evil.com", DOMAIN)).toBe(
      false,
    );
  });

  it("@가 없거나 로컬파트가 비면 거부한다", () => {
    expect(isAllowedCompanyEmail("userdecasight.com", DOMAIN)).toBe(false);
    expect(isAllowedCompanyEmail("@decasight.com", DOMAIN)).toBe(false);
  });

  it("빈 값은 거부한다", () => {
    expect(isAllowedCompanyEmail("", DOMAIN)).toBe(false);
    expect(isAllowedCompanyEmail("user@decasight.com", "")).toBe(false);
  });
});
