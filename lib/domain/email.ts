// 회사 이메일 도메인 검증 (순수 함수).
// 로그인은 허용된 회사 도메인(@decasight.com)만 받는다. (AC2)
// 순수 함수로 분리해 단위 테스트로 규칙을 고정한다.

// 저장용 이메일 정규화 — 앞뒤 공백 제거 + 소문자.
// 1.2 QA 권고 반영: 로그인은 소문자 조회이므로, 등록 시점부터 같은 형식으로 저장해
// "User@…"로 등록된 직원이 로그인하지 못하는 문제를 차단한다.
export function normalizeEmail(email: string): string {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
}

export function isAllowedCompanyEmail(
  email: string,
  allowedDomain: string,
): boolean {
  if (!email || !allowedDomain) return false;

  const normalized = email.trim().toLowerCase();
  const domain = allowedDomain.trim().toLowerCase();

  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0) return false; // "@"가 없거나 로컬파트가 비어있음

  const localPart = normalized.slice(0, atIndex);
  const emailDomain = normalized.slice(atIndex + 1);

  // 로컬파트가 있고, 도메인이 정확히 일치해야 한다(서브도메인 불허).
  return localPart.length > 0 && emailDomain === domain;
}
