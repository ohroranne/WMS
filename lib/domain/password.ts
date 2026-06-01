// 비밀번호 도메인 함수(순수).
// - 임시 비번 생성과 새 비번 규칙 검증을 분리해 단위 테스트로 규칙을 고정한다.
// - 평문 비밀번호는 절대 DB/로그에 남기지 않는다(코딩 표준).

import { randomInt } from "node:crypto";

// 사람이 옮겨 적기 쉬운 문자집합: 혼동 문자(0/O/1/l/I) 제외.
// 영문 대소문자 + 숫자(2~9).
export const TEMP_PASSWORD_CHARSET =
  "ABCDEFGHJKLMNPQRSTUVWXYZ" + // I, O 제외
  "abcdefghijkmnopqrstuvwxyz" + // l 제외
  "23456789"; // 0, 1 제외

const MIN_TEMP_LENGTH = 8;
const MIN_NEW_PASSWORD_LENGTH = 8;

// 임시 비밀번호 생성.
// 무작위성은 Node 표준 `crypto.randomInt` 사용(추측 곤란).
// 최소 길이 보장(외부에서 length를 작게 넘겨도 8자 미만으로 떨어지지 않게).
export function generateTempPassword(length = 10): string {
  const safeLength = Math.max(length, MIN_TEMP_LENGTH);
  const chars: string[] = [];
  for (let i = 0; i < safeLength; i++) {
    chars.push(TEMP_PASSWORD_CHARSET[randomInt(TEMP_PASSWORD_CHARSET.length)]);
  }
  return chars.join("");
}

// 새 비밀번호 검증(가벼운 규칙). 한국어 메시지.
//  - 8자 이상
//  - 공백 문자(스페이스/탭/개행) 포함 금지
export function validateNewPassword(pw: string): { ok: boolean; message?: string } {
  if (typeof pw !== "string" || pw.length === 0) {
    return { ok: false, message: "비밀번호를 입력하세요." };
  }
  if (/\s/.test(pw)) {
    return { ok: false, message: "비밀번호에 공백을 포함할 수 없습니다." };
  }
  if (pw.length < MIN_NEW_PASSWORD_LENGTH) {
    return { ok: false, message: `비밀번호는 ${MIN_NEW_PASSWORD_LENGTH}자 이상이어야 합니다.` };
  }
  return { ok: true };
}
