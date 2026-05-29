// 회사 이메일 도메인 검증 (순수 함수).
// 로그인은 허용된 회사 도메인(@decasight.com)만 받는다. (AC2)
// 순수 함수로 분리해 단위 테스트로 규칙을 고정한다.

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
