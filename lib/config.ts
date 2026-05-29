// 환경변수 단일 접근 지점.
// 규칙: 코드 다른 곳에서 process.env 를 직접 읽지 말고 항상 이 파일을 거친다.
// (오타·누락을 한곳에서 잡고, 기본값/타입을 일관되게 관리하기 위함)

const nodeEnv = process.env.NODE_ENV ?? "development";

export const config = {
  // DB 접속 주소 (필수)
  databaseUrl: process.env.DATABASE_URL ?? "",

  // 로그인/세션 — Story 1.2부터 사용
  authSecret: process.env.AUTH_SECRET ?? "",
  authUrl: process.env.AUTH_URL ?? "",

  // 정기 자동 실행(cron) 호출용 비밀키 — 이후 스토리
  cronSecret: process.env.CRON_SECRET ?? "",

  // 영수증·물품 사진 저장 폴더
  uploadDir: process.env.UPLOAD_DIR ?? "./data/uploads",

  // 허용 이메일 도메인 — Story 1.2부터 사용
  allowedEmailDomain: process.env.ALLOWED_EMAIL_DOMAIN ?? "decasight.com",

  // 시간대 (한국 표준시 고정 — NFR9)
  tz: process.env.TZ ?? "Asia/Seoul",

  // 실행 모드
  nodeEnv,
  isProduction: nodeEnv === "production",
};
