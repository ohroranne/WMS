import { describe, it, expect } from "vitest";
import { isAllowedCompanyEmail, normalizeEmail } from "@/lib/domain/email";

const DOMAIN = "decasight.com";

describe("normalizeEmail — 저장용 이메일 정규화 (AC1, AC5)", () => {
  it("앞뒤 공백을 제거한다", () => {
    expect(normalizeEmail("  user@decasight.com  ")).toBe("user@decasight.com");
  });

  it("대문자를 소문자로 바꾼다", () => {
    expect(normalizeEmail("User@Decasight.COM")).toBe("user@decasight.com");
  });

  it("공백+대문자 혼합도 한번에 정규화한다", () => {
    expect(normalizeEmail("  Jane.DOE@Decasight.com ")).toBe(
      "jane.doe@decasight.com",
    );
  });

  it("이미 소문자/공백 없는 값은 그대로 둔다", () => {
    expect(normalizeEmail("user@decasight.com")).toBe("user@decasight.com");
  });

  it("빈 입력은 빈 문자열로 반환한다", () => {
    expect(normalizeEmail("")).toBe("");
    expect(normalizeEmail("   ")).toBe("");
  });
});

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
