# Tech Stack

이 표는 프로젝트 전체의 **확정 기술 선택**이며 단일 기준이다. 모든 개발은 이 버전을 사용한다. (8명 규모·비용 0원·비전공자 유지보수 기준으로 "지루하지만 검증된" 기술을 우선 선택했다.)

## Technology Stack Table

> **버전 고정 원칙:** 아래는 개발 시작 시점(Story 1.1)에 고정할 **목표 버전**이다. `npm install` 후 생성되는 **`package-lock.json`이 정확 패치 버전의 최종 기준(single source of truth)** 이며, 임의 업그레이드는 금지한다. PostgreSQL은 Docker 이미지 태그(`postgres:16`)로 고정한다.

| Category | Technology | Version | Purpose | Rationale |
| --- | --- | --- | --- | --- |
| Runtime | Node.js | 20 LTS (20.x) | 실행 환경 | 짝수 LTS, Next.js 15 지원. 컨테이너 베이스 이미지도 동일 |
| Frontend Language | TypeScript | 5.7.x | 타입 안전 언어 | 비전공자/AI가 안전하게 수정. 컴파일 단계에서 실수 차단 |
| Frontend Framework | Next.js (App Router) | 15.1.x | 풀스택 React 프레임워크 | 화면+서버 로직 통합, 모바일 우선 반응형, 자체 호스팅 가능 |
| UI Runtime | React | 19.0.x | UI 렌더링 | Next.js 15.1 표준 |
| UI Component Library | shadcn/ui (Radix UI 기반) | CLI 최신 고정(설치 시점 커밋) | 복붙형 접근성 컴포넌트 | 라이브러리가 아니라 코드를 프로젝트에 복사 → 버전은 커밋된 코드로 고정 |
| CSS Framework | Tailwind CSS | 3.4.x | 유틸리티 CSS | 브랜드 색·큰 버튼·반응형을 빠르게. shadcn과 안정 호환(3.4 라인 고정) |
| State Management | React 내장 (Server Components + Server Actions), 필요 시 Zustand 5.0.x | - | 상태 관리 | 서버 상태는 서버가 보유 → 클라이언트 전역 상태 최소화로 단순함 유지 |
| Backend Language | TypeScript | 5.7.x | 서버 로직 | 프론트와 동일 언어 → 학습·유지보수 단일화 |
| Backend Framework | Next.js Server Actions + Route Handlers | 15.1.x | 서버 로직 | 별도 백엔드 서버 불필요. 타입 안전한 호출 |
| API Style | Server Actions (주) + REST Route Handler (보조) | - | 데이터 변경/조회 | 폼 제출·변경은 Server Action, 외부 호출(cron·파일·health)만 REST |
| Database | PostgreSQL | 16.x (Docker `postgres:16`) | 관계형 DB | 무료·견고·트랜잭션 정합성. Docker로 간단 운영 |
| ORM | Prisma | 6.1.x | 타입 안전 DB 접근·마이그레이션 | 스키마 한 곳 정의, 타입 자동 생성, 마이그레이션 관리 |
| Cache | 없음 (N/A) | - | - | 8명 규모 트래픽에 캐시 불필요. 단순함 우선 |
| File Storage | 사내 서버 디스크 (Docker 볼륨) | - | 영수증·물품 사진 보관 | 외부 유출 금지·5년 보관(NFR4). 클라우드 스토리지 미사용 |
| Authentication | Auth.js / next-auth | 5.0.x (v5) | 로그인·세션·역할 | 이메일/비밀번호, 사원/관리자 role, 앱 내장·무료 |
| Password Hashing | bcryptjs | 2.4.x | 비밀번호 해싱 | 평문 저장 금지, 표준 단방향 해시. 네이티브 빌드 불필요(컨테이너 단순) |
| Validation | Zod | 3.24.x | 입력 검증·타입 | Server Action 입력을 경계에서 검증, 프론트/백 공유 스키마 |
| Frontend Testing | Vitest + React Testing Library | 2.1.x + 16.x | 컴포넌트 단위 테스트 | 빠르고 Vite 기반. 핵심 컴포넌트 위주 |
| Backend Testing | Vitest | 2.1.x | **계산 로직 단위 테스트(필수)** | 잔액·이월·소멸·일할계산을 규정 수치로 검증 — 최우선 |
| E2E Testing | Playwright (선택) | 1.49.x | 주요 흐름 점검 | PRD상 UI는 수동 점검 기본. E2E는 핵심 흐름 한정 선택 |
| Build / Bundler | Next.js 내장 (Turbopack/webpack) | 15.1.x | 빌드·번들 | 별도 도구 불필요 |
| Containerization | Docker Engine + Docker Compose | 호스트 설치 버전 고정 | 배포 단위 | 앱+DB 2컨테이너로 단순 배포. 수석님 서버 설치 버전 기록 |
| Scheduler | 호스트 cron 또는 경량 cron 컨테이너 | - | 매월 1일·정기취합 자동 실행 | KST 기준, 보안 API 호출 방식. 실행 기록·재실행(NFR8) |
| IaC | Docker Compose 파일 (docker-compose.yml) | - | 인프라 정의 | Terraform 등 불필요. compose 파일이 곧 인프라 |
| CI/CD | (선택) GitHub Actions 또는 수동 배포 스크립트 | - | 빌드·배포 | 사내 단일 서버. 초기엔 수동 스크립트로 충분 |
| Logging | Next.js 콘솔 로그 + DB 감사/실행 기록 테이블 | - | 운영 가시성 | 외부 로깅 SaaS 불필요. cron 실행·관리자 변경을 DB에 기록 |
| Monitoring | 최소 (헬스체크 + cron 실행 기록 + 실패 배너) | - | 상태 확인 | 8명 규모에 APM 과도. /health + CronJobLog + 관리자 알림으로 충분 |
