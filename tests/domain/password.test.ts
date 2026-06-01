import { describe, it, expect } from "vitest";
import {
  generateTempPassword,
  TEMP_PASSWORD_CHARSET,
  validateNewPassword,
} from "@/lib/domain/password";

describe("generateTempPassword — 임시 비밀번호 생성 (AC2, AC4)", () => {
  it("기본 길이는 10자다", () => {
    const pw = generateTempPassword();
    expect(pw).toHaveLength(10);
  });

  it("지정한 길이로 생성한다(최소 8자 보장)", () => {
    expect(generateTempPassword(12)).toHaveLength(12);
    expect(generateTempPassword(16)).toHaveLength(16);
    // 8자 미만을 요청해도 8자로 끌어올린다
    expect(generateTempPassword(4).length).toBeGreaterThanOrEqual(8);
  });

  it("허용된 문자집합 안에서만 만든다(혼동 문자 0/O/1/l/I 제외)", () => {
    for (let i = 0; i < 50; i++) {
      const pw = generateTempPassword();
      for (const ch of pw) {
        expect(TEMP_PASSWORD_CHARSET.includes(ch)).toBe(true);
      }
      // 혼동 문자가 포함되지 않음을 명시적으로 한 번 더 확인
      expect(/[0O1lI]/.test(pw)).toBe(false);
    }
  });

  it("호출마다 다른 값을 만든다(추측 곤란)", () => {
    const set = new Set<string>();
    for (let i = 0; i < 20; i++) set.add(generateTempPassword());
    // 길이 10·문자집합 ~55자 → 충돌 확률 극히 낮음
    expect(set.size).toBe(20);
  });
});

describe("validateNewPassword — 새 비밀번호 규칙", () => {
  it("8자 이상이면 통과한다", () => {
    expect(validateNewPassword("abcdefgh").ok).toBe(true);
    expect(validateNewPassword("A1b2C3d4e5").ok).toBe(true);
  });

  it("빈 문자열은 거부한다", () => {
    const r = validateNewPassword("");
    expect(r.ok).toBe(false);
    expect(r.message).toBeTruthy();
  });

  it("8자 미만은 한국어 메시지로 거부한다", () => {
    const r = validateNewPassword("abc12");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/8자/);
  });

  it("공백 문자가 포함되면 거부한다", () => {
    expect(validateNewPassword("abcd efgh").ok).toBe(false);
    expect(validateNewPassword("abcdefgh\n").ok).toBe(false);
    expect(validateNewPassword("\tabcdefgh").ok).toBe(false);
  });
});
