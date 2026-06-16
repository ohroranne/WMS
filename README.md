# 자율운영비 관리 시스템 (가칭)

데카사이트 자율운영비(복지비) 사용·정산을 한곳에서 관리하는 사내 웹 시스템입니다.
이 문서는 **비전공자도 그대로 따라 할 수 있게** 실행·배포 절차를 단계별로 정리했습니다.

> 기술 구성: Next.js 15.1 + PostgreSQL 16 + Prisma 6.1 (모두 무료, 사내 Docker 서버 자체 호스팅)
> 접속 포트: **3100**

---

## 1. 사전 준비 (한 번만)

내 컴퓨터(또는 서버)에 아래 두 가지가 설치되어 있어야 합니다.

| 프로그램 | 용도 | 확인 명령 |
| --- | --- | --- |
| **Node.js 20 LTS** | 앱 실행·빌드 | `node -v` → `v20.x` |
| **Docker Desktop** | 데이터베이스(PostgreSQL) 실행 | `docker -v` |

- Node.js: https://nodejs.org 에서 **20 LTS** 버전 설치 (20번대 권장)
- Docker Desktop(Windows): https://www.docker.com/products/docker-desktop 에서 설치 후 실행

---

## 2. 최초 셋업 (처음 한 번만)

PowerShell(또는 터미널)에서 프로젝트 폴더로 이동한 뒤, 위에서 아래로 순서대로 실행하세요.

```powershell
# (1) 의존성 설치
npm install
#   ※ 만약 설치 후 'tsc/tailwind 같은 개발 도구가 없다'는 오류가 나면,
#     환경에 NODE_ENV=production 이 걸린 경우입니다. 아래로 다시 설치하세요:
#     npm install --include=dev

# (2) 환경변수 파일 만들기 (견본 복사 후 값 채우기)
Copy-Item .env.example .env
#   .env 파일을 열어 DATABASE_URL, AUTH_SECRET 등을 채웁니다.
#   (로그인 기능은 다음 단계 스토리부터라, 지금은 기본값으로 충분합니다)

# (3) 데이터베이스 컨테이너만 먼저 띄우기
docker compose up -d db

# (4) 데이터베이스에 표(테이블) 만들기 (마이그레이션)
npx prisma migrate dev --name init

# (5) 첫 로그인용 관리자 계정 만들기 (시드)
npx prisma db seed

# (6) 개발 서버 실행
npm run dev
```

실행되면 브라우저에서 접속:

- 로그인 화면: **http://localhost:3100/login**
  - 관리자 계정: **admin@decasight.com** / 비밀번호 **decasight1234**
  - 직원 계정: **employee@decasight.com** / 비밀번호 **decasight1234**
  - 관리자는 로그인 시 관리자 홈(`/admin`), 직원은 직원 대시보드(`/dashboard`)로 이동합니다. 직원이 `/admin`에 접근하면 자동으로 막힙니다.
  - ⚠️ 운영 서버에 올릴 때는 이 초기 비밀번호를 **반드시 변경**하세요.
- 첫 화면(소개): **http://localhost:3100**
- 서버·DB 상태 확인: **http://localhost:3100/api/health**
  - 정상: `{"status":"ok","db":"up", ...}` (HTTP 200)
  - DB 꺼짐: `{"status":"error","db":"down"}` (HTTP 503)

> 로그인하지 않은 채 `/dashboard` 같은 보호 화면에 들어가면 자동으로 로그인 화면으로 이동합니다.

---

## 3. 평소 개발할 때

```powershell
docker compose up -d db   # DB 컨테이너 실행 (이미 떠 있으면 생략)
npm run dev               # 개발 서버 실행 → http://localhost:3100
```

코드를 저장하면 화면이 자동으로 새로고침됩니다.

---

## 4. 전체를 Docker로 실행 (배포 방식)

앱과 DB를 **두 컨테이너로 함께** 띄웁니다. 사내 서버 배포도 이 방식입니다.

```powershell
docker compose up -d --build
```

- 앱(서버 본인 PC에서): http://localhost:3100
- 중지: `docker compose down` (데이터는 보존됩니다)
- 완전 초기화(데이터까지 삭제): `docker compose down -v`  ← 주의: DB 내용이 사라집니다

### 다른 PC·폰에서 사내 IP나 도메인으로 접속하기

사내 서버에 배포한 뒤에는 **같은 네트워크의 다른 PC나 폰**에서 서버의 IP 주소나 도메인으로 접속합니다. (서버 IP는 서버에서 `ipconfig` 로 확인)

- 로그인 화면: **http://<사내IP-또는-도메인>:3100/login**
  - 예) `http://192.168.0.10:3100/login`  또는  `http://welfare.사내도메인:3100/login`
- 첫 화면(소개): **http://<사내IP-또는-도메인>:3100**
- 서버·DB 상태 확인: **http://<사내IP-또는-도메인>:3100/api/health**

> 접속 주소(localhost·IP·도메인 무엇이든)는 **고정해 둘 필요가 없습니다.** `.env` 의 `AUTH_TRUST_HOST=true` 덕분에
> 로그인이 접속한 실제 주소를 자동으로 따라갑니다. 그래서 `AUTH_URL` 은 비워두었습니다.
> (특정 주소로 고정하고 싶을 때만 `.env` 의 `AUTH_URL` 에 그 주소를 채우면 됩니다.)

> 컨테이너 안에서는 DB 주소 host 가 `localhost` 가 아니라 compose 서비스명 `db` 입니다.
> 이 값은 `docker-compose.yml` 이 자동으로 넣어주므로 따로 신경 쓰지 않아도 됩니다.

---

## 5. 테스트 실행

```powershell
npm test          # 한 번 실행
npm run test:watch  # 파일 바뀔 때마다 자동 실행
```

> 앞으로 잔액·이월·소멸 같은 **금액 계산이 규정대로 맞는지**를 이 테스트로 검증합니다.

---

## 6. 폴더 구조 (요약)

```
app/                 화면 + 서버 로직 (App Router)
  api/health/        서버·DB 상태 확인 경로
components/          UI 컴포넌트 (ui/ = shadcn 예정)
lib/
  domain/            순수 계산 함수 (단위 테스트 대상)
  services/          트랜잭션·오케스트레이션
  db.ts              DB 연결 (Prisma)
  config.ts          환경변수 단일 접근 창구
prisma/
  schema.prisma      DB 구조 단일 정의서
tests/               Vitest 테스트
data/uploads/        영수증·물품 사진 (git 제외, 볼륨 마운트)
docker-compose.yml   앱 + DB 실행 정의
Dockerfile           앱 프로덕션 이미지
```

---

## 7. 운영 메모

- **이미지 태그**: 배포 시 `latest` 만 쓰지 말고 버전 태그(예: `app:1.0.0`)를 함께 붙이는 것을 권장합니다(롤백 대비). 자동화는 이후 단계에서 추가합니다.
- **백업**: DB 데이터는 `db-data` named volume 에 저장됩니다. 정기 백업 절차는 이후 스토리에서 마련합니다.
- **시간대**: 한국 표준시(KST) 고정. `.env` 의 `TZ=Asia/Seoul`.
