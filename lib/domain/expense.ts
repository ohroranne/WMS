// 사용 내역 등록에 쓰이는 순수 함수 모음 (Story 2.1).
// DB·파일 IO 없음 — 입력→출력만 검증한다. (architecture/coding-standards.md)

// "YYYY-MM-DD" 문자열을 KST 자정 Date 로 변환.
// 잘못된 형식·존재하지 않는 날짜는 null.
export function parsePaidAtKst(ymd: string): Date | null {
  if (typeof ymd !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;

  const [, y, m, d] = match;
  const month = Number.parseInt(m, 10);
  const day = Number.parseInt(d, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // KST 자정 = UTC 전날 15:00. ISO 문자열로 만들고 Date 가 파싱하게 한다.
  const iso = `${y}-${m}-${d}T00:00:00+09:00`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  // 2월 30일처럼 범위 내지만 존재하지 않는 날짜는 Date 가 다음 달로 굴려버리므로,
  // 다시 KST 로 분해해 입력과 동일한 Y-M-D 인지 검사한다.
  const back = toYearMonthDayKst(date);
  if (back !== `${y}-${m}-${d}`) return null;
  return date;
}

// Date → KST 기준 "YYYY-MM" (정산·마감의 단일 기준)
export function toYearMonthKst(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).format(d);
}

// Date → KST 기준 "YYYY-MM-DD" (결제일 표기·수정 요청 변경 판정 기준 — Story 5.1)
export function toYmdKst(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// 내부 헬퍼: parsePaidAtKst 의 유효성 재검증용
function toYearMonthDayKst(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
