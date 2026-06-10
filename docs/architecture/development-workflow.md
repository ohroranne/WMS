# Development Workflow

## Local Development Setup

### Prerequisites
```bash
# Node.js 20 LTS, Docker Desktop 설치
node -v   # v20.x
docker -v
```

### Initial Setup
```bash
npm install
cp .env.example .env                 # 환경변수 채우기
docker compose up -d db              # DB만 먼저 실행
npx prisma migrate dev               # 스키마 적용
npx prisma db seed                   # 초기 관리자 계정 생성
```

### Development Commands
```bash
# 앱 개발 서버 (DB는 docker로 띄운 상태)
npm run dev

# 전체(앱+DB)를 docker로
docker compose up

# 빠른 단위 테스트 (계산 로직 우선, DB 무의존)
npm run test            # Vitest 도메인/단위 전체 (통합 *.integration.test.ts 는 제외)
npm run test:watch      # 워치 모드

# 통합(DB 의존) 테스트 — 실제 PostgreSQL 필요
npm run db:up              # 테스트/개발용 DB 컨테이너 시작
npm run test:integration   # welfare_test DB 에서 통합 테스트 (자동 생성·마이그레이션·격리)
npm run db:down            # 끝나면 컨테이너 중지(데이터 보존)
```

## Environment Configuration
```bash
# .env (사내 서버 / 로컬 공통)
DATABASE_URL=postgresql://user:pass@localhost:5432/welfare
AUTH_SECRET=<openssl rand -base64 32 로 생성>
AUTH_URL=http://<사내서버주소>
CRON_SECRET=<cron 호출용 비밀키>
UPLOAD_DIR=/app/data/uploads          # 사내 디스크 볼륨 경로
ALLOWED_EMAIL_DOMAIN=decasight.com
TZ=Asia/Seoul                          # KST 고정 (NFR9)
```
