# 자율운영비 관리 시스템 (가칭) Fullstack Architecture Document

## Introduction

이 문서는 「자율운영비 관리 시스템(가칭)」의 **전체(풀스택) 아키텍처**를 정의한다. 백엔드 시스템, 프론트엔드 구현, 그리고 둘의 통합 방식을 한 문서에 담아, AI 협업 기반 개발의 **단일 기준(single source of truth)** 역할을 한다.

이 시스템은 Next.js 하나로 화면과 서버 로직을 모두 처리하는 **풀스택 모놀리식** 구조이므로, 전통적으로 분리되던 백엔드·프론트엔드 아키텍처 문서를 하나로 합쳐 관리한다. 8명 규모의 사내 도구이고 비전공자 1인 + AI가 유지보수하므로, **단순함**을 모든 결정의 우선 기준으로 삼는다(NFR5).

본 문서의 모든 비즈니스 규칙(이월·소멸·한도·일할계산·예산 산정)은 프로젝트 루트의 「자율운영비 운영 규정(검토용 초안)」.docx (v1.0, 시행 2026-05-26)를 **단일 기준**으로 한다. 규칙과 코드가 충돌하면 항상 규정 문서가 우선한다.

### Starter Template or Existing Project

**N/A - Greenfield project (신규 프로젝트).**

별도 스타터 템플릿이나 기존 코드베이스를 확장하는 것이 아니다. `create-next-app`(TypeScript)으로 깨끗하게 시작한다. 멀티패키지 모노레포 스타터(Nx, Turborepo 등)는 8명 규모에 과도하므로 채택하지 않는다 — 이유는 아래 Repository Structure 참고.

### Change Log

| Date       | Version | Description                          | Author           |
| ---------- | ------- | ------------------------------------ | ---------------- |
| 2026-05-28 | v1.0    | PRD 기반 풀스택 아키텍처 최초 작성 (전체 초안)     | Winston (Architect) |
| 2026-05-28 | v1.1    | 체크리스트 지적 5건 반영: 규정 전문 대조·일할 확인항목 명시, 버전 고정, cron 실패 능동 알림(NFR8), 백업·복구·롤백, 전송·저장 보안 | Winston (Architect) |

## High Level Architecture

### Technical Summary

본 시스템은 **Next.js(App Router) 단일 애플리케이션 + PostgreSQL** 로 구성되는 풀스택 모놀리식 웹앱이다. 화면은 React 기반 반응형(모바일 우선) UI로 제공하고, 서버 로직은 Next.js의 **Server Actions**(데이터 변경)와 **Route Handlers**(헬스체크·파일 제공·cron 트리거)로 처리한다. 데이터 접근은 타입 안전 ORM인 **Prisma**를 통해 이뤄지며, 인증은 **Auth.js(NextAuth v5)** 의 이메일/비밀번호 방식으로 사원/관리자 권한을 구분한다. 앱과 DB는 **Docker Compose** 로 묶어 사내 리눅스 서버(사설 IP, 외부는 VPN)에 배포하고, 매월 1일 자동 처리(지급·이월·소멸)는 서버 **cron**이 보안 API를 호출하는 방식으로 KST 기준 실행된다. 이 단순한 2컨테이너(앱+DB) 구조는 "비용 0원·비전공자 유지보수·정합성 100%"라는 PRD 목표를 직접 달성한다.

### Platform and Infrastructure Choice

PRD의 Technical Assumptions(사내 Docker 자체 호스팅, 비용 0원, 외부 클라우드 미사용)는 **비협상 조건**이다. 따라서 일반적인 클라우드 옵션(Vercel+Supabase, AWS 등)은 검토 대상이 아니며, 사내 인프라 위에서 어떻게 단순하게 구성할지가 핵심이다.

**Platform:** 사내 Docker 리눅스 서버 (16GB RAM / 1TB / 수석님 관리) 위의 Docker Compose 자체 호스팅
**Key Services:**
- `app` 컨테이너 — Next.js 애플리케이션(웹 + 서버 로직)
- `db` 컨테이너 — PostgreSQL 16
- (선택) `cron` — 호스트 cron 또는 경량 스케줄러 컨테이너가 앱의 보안 API를 호출
- 영수증·물품 사진 — Docker 볼륨으로 마운트한 **사내 서버 디스크**에 저장(외부 유출 없음, 국세기본법 5년 보관 — NFR4)

**Deployment Host and Regions:** 사내 사설 IP 대역(단일 사내 서버). 리전 개념 없음. 외부(재택·출장) 접속은 VPN을 통해서만 허용(NFR2). 모든 시각 처리는 한국 표준시(KST, `TZ=Asia/Seoul`) 기준(NFR9).

### Repository Structure

**Structure:** 단일 저장소(Single Repository) — 하나의 Next.js 프로젝트
**Monorepo Tool:** 사용 안 함 (불필요)
**Package Organization:** 단일 Next.js 앱 내부를 폴더로 구획(`app/`, `lib/`, `components/`, `prisma/`)

> PRD는 "Monorepo"라고 표현했지만, 이는 *"프론트·백엔드·DB 스키마·배포 설정을 한 저장소에 둔다"* 는 의미다. Next.js 풀스택은 이미 한 프로젝트 안에 프론트와 백엔드가 함께 있으므로, Turborepo·Nx 같은 멀티패키지 모노레포 **도구는 도입하지 않는다**. 멀티패키지 구조는 빌드·의존성 관리 복잡도를 높여 비전공자 유지보수(NFR5)에 해롭다. 공유 타입은 별도 패키지 대신 앱 내 `lib/types`·Prisma 생성 타입으로 충분하다.

### High Level Architecture Diagram

```mermaid
graph TD
    subgraph 사용자
        EMP[직원<br/>모바일 우선]
        ADM[관리자<br/>PC 우선]
    end

    subgraph 사내망 / VPN
        EMP -->|HTTPS| APP
        ADM -->|HTTPS| APP
    end

    subgraph Docker Compose - 사내 리눅스 서버
        APP[Next.js App 컨테이너<br/>화면 + Server Actions + Route Handlers]
        DB[(PostgreSQL 16<br/>db 컨테이너)]
        DISK[/사내 디스크 볼륨<br/>영수증·물품 사진/]
        APP -->|Prisma| DB
        APP -->|읽기/쓰기| DISK
    end

    CRON[서버 cron<br/>KST 매월 1일·정기취합]
    CRON -->|보안 API 호출| APP

    AUTH[Auth.js<br/>이메일/비밀번호 + 역할]
    APP -.내장.- AUTH
```

### Architectural Patterns

- **Fullstack Monolith (풀스택 모놀리식):** Next.js 하나가 화면과 서버 로직을 모두 담당 - _Rationale:_ 8명 규모에서 마이크로서비스·서버리스는 과도한 복잡성. 단일 앱이 배포·디버깅·유지보수가 가장 단순(NFR5).
- **Server Actions 우선, Route Handler 보조:** 데이터 변경(등록·수정·승인)은 타입 안전한 Server Action으로, 외부에서 호출되는 엔드포인트(헬스체크·cron·파일 제공)만 Route Handler로 - _Rationale:_ Server Action은 프론트-백엔드 사이 수동 fetch/타입 중복을 없애 비전공자 실수를 줄인다.
- **Pure-Function Domain Layer (순수 함수 도메인 계층):** 잔액·이월·소멸·일할계산 등 핵심 계산을 DB와 분리된 순수 함수(`lib/domain/`)로 작성 - _Rationale:_ 규정 수치로 단위 테스트하기 쉽고, 계산 정확성(정합성 100%)을 코드로 보증. **이 프로젝트에서 가장 중요한 패턴.**
- **Ledger Pattern (원장/거래내역 누적):** 개인 잔액·공동 예산을 "현재 값" 컬럼이 아니라 **거래내역의 합**으로 표현 - _Rationale:_ 지급·사용·이월·소멸·환불·예약을 모두 추적 가능한 기록으로 남겨 정산 정합성과 감사 추적성을 확보. 잔액 불일치 사고를 원천 차단.
- **Repository via Prisma:** 데이터 접근은 Prisma Client로 단일화, 직접 SQL 금지 - _Rationale:_ 타입 안전·마이그레이션 관리·SQL 인젝션 방지.
- **Role-Based Access Control (RBAC):** 사원/관리자 역할을 미들웨어 + Server Action 진입부에서 일관 검증 - _Rationale:_ 권한 분리(FR13, 개인 간식비 본인만 조회 등)를 코드 한 곳에서 보증.
- **Idempotent Scheduled Jobs (멱등 스케줄 작업):** 매월 1일 자동 처리는 실행 기록(CronJobLog)을 확인해 중복 실행을 방지하고 재실행 가능 - _Rationale:_ 관리자 부재와 무관한 자동화 + 실패 시 안전한 재실행(NFR7, NFR8).

## Tech Stack

이 표는 프로젝트 전체의 **확정 기술 선택**이며 단일 기준이다. 모든 개발은 이 버전을 사용한다. (8명 규모·비용 0원·비전공자 유지보수 기준으로 "지루하지만 검증된" 기술을 우선 선택했다.)

### Technology Stack Table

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

## Data Models

PRD 요구사항에서 도출한 핵심 엔티티(개념 모델)다. 프론트와 백엔드가 Prisma 생성 타입으로 공유한다. 모든 **금액은 정수 KRW**(원 단위, 소수점 없음)로 저장한다.

> **설계 핵심:** 개인 잔액과 공동 예산은 "현재 금액" 한 칸으로 저장하지 않고, **거래내역(Ledger)의 합**으로 계산한다. 지급·사용·이월·소멸·환불·예약 하나하나가 기록으로 남아야 정산이 100% 맞아떨어지고, 나중에 "왜 이 잔액이지?"를 추적할 수 있기 때문이다.

### User (직원 / 사용자)

**Purpose:** 로그인 주체이자 결제자. 사원/관리자 역할과 입사일(일할계산·예산 기준)을 보유.

**Key Attributes:**
- id: string (cuid) - 식별자
- email: string - 회사 이메일(@decasight.com), 고유
- name: string - 이름
- hashedPassword: string - bcrypt 해시
- role: enum(EMPLOYEE, ADMIN) - 권한
- hireDate: Date - 입사일(일할계산·재직 인원 기준)
- status: enum(ACTIVE, INACTIVE) - 재직 상태(예산 산정 기준)
- mustChangePassword: boolean - 최초 로그인 시 비번 변경 강제

#### Relationships
- 1:N Expense (결제자로서 등록한 사용 내역)
- 1:N PersonalLedger (개인 간식비 거래내역)
- 1:N PurchaseRequest (온라인 구매 신청)
- 1:N ExpenseAttendee (회식 참석자로 포함)

### Expense (사용 내역)

**Purpose:** 모든 카테고리(개인 간식비·회식비·공용 복지비)의 결제 1건. 공통 항목 + 카테고리별 추가 입력.

**Key Attributes:**
- id, payerId(결제자=User), category: enum(PERSONAL_SNACK, TEAM_DINNER, COMMON_WELFARE)
- amount: int (원), paidAt: Date (결제 일자), merchant: string (매장), items: string (품목), memo: string?
- dinnerRound: string? (회식 회차, "○월 제○회 회식" — 회식비만)
- status: enum(ACTIVE, REFUNDED, VOID) - 환불/취소 반영
- yearMonth: string (정산·마감 기준, "2026-05")
- createdAt

#### Relationships
- N:1 User(payer)
- 1:N Attachment (영수증/물품 사진)
- 1:N ExpenseAttendee (회식 참석자 — 회식비만)

### Attachment (첨부 사진)

**Purpose:** 영수증·물품 사진 등 증빙. 사내 디스크에 파일로 저장하고 경로만 DB에 기록.

**Key Attributes:**
- id, expenseId, type: enum(RECEIPT, PRODUCT)
- filePath: string (사내 디스크 상대경로), originalName, mimeType, sizeBytes, createdAt

#### Relationships
- N:1 Expense

### ExpenseAttendee (회식 참석자)

**Purpose:** 회식비 참석자 명단(규정 4.4조 필수).

**Key Attributes:**
- id, expenseId, userId? (등록 직원 연결), name (직원 아닌 참석자 대비 이름 보관)

#### Relationships
- N:1 Expense, N:1 User(optional)

### PersonalLedger (개인 간식비 거래내역)

**Purpose:** 개인 간식비 잔액의 단일 진실. 잔액 = 해당 직원 거래내역 합. 사용 가능 잔액 = 거래내역 합 − 예약(보류)액.

**Key Attributes:**
- id, userId, yearMonth
- type: enum(GRANT 지급, CARRYOVER 이월, EXPIRE 소멸, SPEND 사용, REFUND 환불, RESERVE 예약, RESERVE_RELEASE 예약해제, INITIAL_PRORATE 입사월 일할지급)
- amount: int (부호 있음 — 지급/이월/환불/예약해제 +, 사용/소멸/예약 −)
- relatedExpenseId?, relatedRequestId?, memo, createdAt

#### Relationships
- N:1 User

### CommonBudgetLedger (공동 예산 거래내역)

**Purpose:** 회식비·공용 복지비의 회사 단위 공동 예산. 카테고리별 잔액 = 거래내역 합. 개인에게 귀속되지 않음.

**Key Attributes:**
- id, category: enum(TEAM_DINNER, COMMON_WELFARE), yearMonth
- type: enum(GRANT, CARRYOVER, EXPIRE, SPEND, REFUND)
- amount: int (부호 있음), headcountAtGrant: int? (지급 시점 재직 인원 기록), relatedExpenseId?, memo, createdAt

### PurchaseRequest (온라인 구매 신청)

**Purpose:** 개인 간식비 온라인 구매 신청·예약·결제·수령 추적(규정 3.4조).

**Key Attributes:**
- id, requesterId, itemUrl, quantity, estimatedAmount: int
- status: enum(REQUESTED, BATCHED, PURCHASED, RECEIVED, CANCELLED, RETURNED)
- reservedAmount: int, batchId?, createdAt

#### Relationships
- N:1 User(requester), N:1 PurchaseBatch(optional)

### PurchaseBatch (정기 취합)

**Purpose:** 관리자가 정기 일정에 신청을 모아 일괄 결제.

**Key Attributes:**
- id, scheduledAt, closedAt?, status: enum(OPEN, CLOSED, PAID), adminId?, createdAt
- 1:N Attachment (결제 영수증/주문 내역)

### EditRequest (수정·삭제 요청)

**Purpose:** 직원이 본인 내역 수정·삭제를 요청하고 관리자가 승인(FR16). 직원은 직접 수정·삭제 불가.

**Key Attributes:**
- id, expenseId, requesterId, type: enum(EDIT, DELETE), reason
- proposedChanges: Json? (수정 시 제안 값), status: enum(PENDING, APPROVED, REJECTED)
- reviewedById?, reviewedAt?, createdAt

### MonthlyClose (월 마감)

**Purpose:** 정산 끝난 월을 잠금(FR15). 마감 월은 등록·수정·삭제 차단.

**Key Attributes:**
- id, yearMonth (고유), status: enum(OPEN, CLOSED), closedById?, closedAt?

### CronJobLog (자동 처리 실행 기록)

**Purpose:** 매월 1일 처리·정기취합의 성공/실패 기록과 멱등성·재실행 근거(NFR8).

**Key Attributes:**
- id, jobType: enum(MONTHLY_ROLLOVER, PURCHASE_BATCH), targetYearMonth
- status: enum(RUNNING, SUCCESS, FAILED), detail: Json?, startedAt, finishedAt?

### ScheduleConfig (정기 취합 일정 설정)

**Purpose:** 온라인 구매 취합 요일·마감 시각(관리자 변경 가능, 규정 3.4조).

**Key Attributes:**
- id (단일 행), weekday: int(0~6), cutoffTime: string("11:00"), updatedById?, updatedAt

## Business Rules and Calculation Logic (규정 기반 핵심 로직)

> 이 절은 **이 프로젝트에서 가장 위험하고 중요한 부분**이다. 모든 계산은 규정 문서 조항을 단일 기준으로 하며, `lib/domain/`의 **순수 함수**로 구현하고 규정 예시값으로 **단위 테스트**한다. 화면·DB와 분리하여 계산만 독립적으로 검증한다.

### 개인 간식비 (PERSONAL_SNACK) — 규정 3.2조 / 7.1조

- **월 지급:** 매월 1일 +20,000원 (GRANT)
- **이월:** 전월 미사용 잔액 이월 (CARRYOVER)
- **누적 한도 40,000원:** 지급+이월 후 사용 가능액이 40,000을 초과하면 초과분 소멸 (EXPIRE)
  - `신규가용 = min(전월잔액 + 20,000, 40,000)`
  - `소멸액 = max(0, (전월잔액 + 20,000) − 40,000)`
- **소멸 예정액(대시보드 "안 쓰면 소멸할 금액"):** 다음 1일에 소멸될 금액을 미리 계산
  - `소멸예정 = max(0, 현재잔액 − 20,000)` *(현재잔액 + 20,000이 40,000을 넘는 만큼)*
- **입사월 일할계산(7.1조):** `초기지급 = ceil100(20,000 × (적용 일수 / 그 달 총일수))`
  - **100원 단위 절상(ceil)** — 규정 예시: 13,225원 → 13,300원
  - 입사월은 일할액만 사용 가능, **누적 40,000 한도는 입사 익월부터** 적용
  - ⚠️ **확인 필요(규정 vs PRD 불일치 가능):** 규정 7.1조는 *"입사일 **이후** 일수"*, PRD FR9·Story 2.3은 *"입사일 **포함**"* 으로 표기. 1일 차이가 날 수 있다. **구현 전 경영지원(규정 주관)에 "입사 당일을 일수에 포함하는지" 확인**하고, 확정값을 단위 테스트로 고정한다. (현재 설계 기본값: PRD를 따라 **입사일 포함** = 입사일부터 월말까지의 일수.)

### 회식비 (TEAM_DINNER) — 규정 4.1조 / 4.6조

- **공동 예산(회사 단위):** 매월 1일 `재직인원 × 20,000원` 신규 산정 (GRANT)
- **이월:** 미사용분 이월 (CARRYOVER)
- **인당 환산 누적 40,000 한도:** `총한도 = 재직인원 × 40,000`
  - `신규가용 = min(전월잔액 + 재직인원×20,000, 재직인원×40,000)`
  - `소멸액 = max(0, (전월잔액 + 재직인원×20,000) − 재직인원×40,000)`
- 예산 초과 사용 시 경고(초과분은 대표 승인 별도 처리 — 규정 4.5조, MVP는 경고만)

### 공용 복지비 (COMMON_WELFARE) — 규정 5.1조

- **공동 예산:** 매월 1일 `재직인원 × 10,000원` 신규 산정 (GRANT)
- **이월:** 미사용분 이월, **소멸 한도 없음 → 계속 누적** (EXPIRE 없음)
  - `신규가용 = 전월잔액 + 재직인원×10,000`
- 개인에게 배분·귀속되지 않는 회사 단위 금액

### 입·퇴사·부재 처리 (규정 7장)

- **입사자(7.1조):** 개인 간식비만 일할(위 참고). 회식비·공용비는 입사월부터 인원에 포함하되 일할 미적용.
- **퇴사자(7.2조):** 퇴사 시점까지 사용분만 인정, **개인 간식비 가용 잔액은 자동 소멸**(현금 환급 없음). 구현: 직원 status를 INACTIVE로 바꿀 때 잔여 개인 잔액을 EXPIRE 기록으로 0 처리. 회식비·공용비는 퇴사월까지 인원에 포함(일할 미적용).
- **장기 부재자(7.3조):** 월 실근무가 소정근로의 50% 미만이면 그 달 개인 간식비 **신규 지급 안 함**(누적 잔액은 유지, 익월부터 재개). **출장은 근무로 보아 정상 지급.** → **MVP 범위 외(2차 확장):** PRD Story 2.4 AC5가 명시적으로 미루었다. MVP는 모든 ACTIVE 직원에게 정상 지급하되, 자동 처리 로직에 "지급 대상 여부(eligible)" 판단 자리를 비워둬 2차에 채운다.
- **한도 초과 결제(3.9조):** 개인은 가용 잔액 초과 사용 불가 → 등록 전 경고/차단(FR). 회식비 예산 초과는 대표 승인 별도 처리(4.5조) → MVP는 경고만.

### 규정 대조 결과 (2026-05-28, 규정 v1.0 전문 확인)

본 절의 모든 공식을 규정 .docx 전문과 1:1 대조했다. **개인 간식비(3.2)·회식비(4.1·4.6)·공용 복지비(5.1)·일할 절상(7.1)·첨부 필수(6.4.2)·온라인 대행(3.4) 공식은 규정과 일치함을 확인.** 유일한 확인 항목은 위 일할계산의 "입사일 포함 여부" 표현 차이 1건이다.

### 매월 1일 자동 처리 순서 (멱등)

1. `CronJobLog`에서 해당 월 `MONTHLY_ROLLOVER` 성공 기록 확인 → 이미 있으면 **중단**(중복 방지)
2. 트랜잭션 시작, `CronJobLog` RUNNING 기록
3. 재직(ACTIVE) 직원 수 = `headcount` 산정
4. 각 직원 개인 간식비: 전월잔액 계산 → CARRYOVER, GRANT(+20,000), 한도 초과 시 EXPIRE 기록
5. 회식비 공동 예산: CARRYOVER, GRANT(+headcount×20,000), 초과분 EXPIRE
6. 공용 복지비 공동 예산: CARRYOVER, GRANT(+headcount×10,000) (EXPIRE 없음)
7. 커밋 → `CronJobLog` SUCCESS(headcount·지급/이월/소멸액 detail 기록). 실패 시 롤백 + FAILED 기록 → 관리자 재실행 가능

> **계산 함수는 모두 DB 없이 입력값 → 출력값으로 테스트 가능해야 한다.** 예: `rolloverPersonalSnack({ previousBalance, grant: 20000, cap: 40000 })` → `{ newBalance, expired }`.

## API Specification

API는 **Server Actions(주)** 와 **Route Handlers(보조)** 로 나뉜다. 대부분의 데이터 변경/조회는 타입 안전한 Server Action으로 호출하므로 별도 OpenAPI 스펙을 두지 않고 함수 시그니처가 곧 계약이다. 외부에서 호출되는 REST 엔드포인트만 아래에 명시한다.

### Server Actions (주요 — `app/**/actions.ts`)

| Action | 권한 | 설명 |
| --- | --- | --- |
| `createExpense(input)` | 직원 | 사용 내역 등록(카테고리별 필수 첨부 검증, 잔액/예산 차감) |
| `registerRefund(input)` | 직원 | 환불·취소 등록(잔액 복원) |
| `createPurchaseRequest(input)` | 직원 | 온라인 구매 신청(잔액 예약) |
| `confirmReceipt / reportNotReceived(id)` | 직원 | 수령 확인 / 미수령·반품(예약 확정 또는 복원) |
| `requestEdit / requestDelete(input)` | 직원 | 수정·삭제 요청 생성 |
| `reviewEditRequest(id, decision)` | 관리자 | 수정·삭제 요청 승인/반려 |
| `createEmployee / resetPassword / updateEmployee` | 관리자 | 직원 계정·비번·정보 관리 |
| `closeMonth / reopenMonth(yearMonth)` | 관리자 | 월 마감/해제 |
| `runPurchaseBatch / markBatchPaid(id)` | 관리자 | 정기 취합·일괄 결제 처리 |
| `updateScheduleConfig(input)` | 관리자 | 취합 일정 변경 |

### REST Route Handlers (`app/api/**/route.ts`)

```yaml
openapi: 3.0.0
info:
  title: 자율운영비 관리 시스템 Internal API
  version: 1.0.0
  description: 외부(cron·브라우저 직접 요청)에서 호출되는 최소 REST 엔드포인트
servers:
  - url: http://<사내서버>/api
    description: 사내망 / VPN 전용
paths:
  /health:
    get:
      summary: 헬스체크 (앱·DB 연결 확인)
      responses: { "200": { description: OK } }
  /cron/monthly-rollover:
    post:
      summary: 매월 1일 자동 처리 실행 (멱등). cron이 호출
      security: [ { cronSecret: [] } ]
      responses: { "200": { description: 처리 결과 }, "409": { description: 이미 처리됨 } }
  /cron/purchase-batch:
    post:
      summary: 온라인 구매 정기 취합 마감 처리. cron이 호출
      security: [ { cronSecret: [] } ]
      responses: { "200": { description: OK } }
  /files/{attachmentId}:
    get:
      summary: 첨부 이미지 제공(로그인·권한 검증 후 디스크에서 스트리밍)
      security: [ { sessionAuth: [] } ]
      responses: { "200": { description: 이미지 바이너리 }, "403": { description: 권한 없음 } }
```

> `/cron/*`는 헤더의 비밀키(`CRON_SECRET`)로만 호출 가능. `/files/*`는 세션 + 권한(개인 간식비 사진은 본인/관리자만) 검증 후 제공 — 사진을 정적 폴더로 직접 노출하지 않는다(NFR4 유출 방지).

## Components

풀스택 전반의 주요 논리 컴포넌트다.

### Web UI (화면 계층)

**Responsibility:** 직원·관리자 화면 렌더링. 모바일 우선 반응형, 카드형 대시보드, 단계 최소화 등록 폼, 모바일 카메라 호출.

**Key Interfaces:**
- 직원: 대시보드 / 사용 내역 등록 / 공동 예산 / 온라인 구매 신청
- 관리자: 정산 대시보드 / 직원 관리 / 수정·삭제 승인 / 취합·결제

**Dependencies:** Server Actions, Auth 세션
**Technology Stack:** Next.js App Router(React 19), Tailwind, shadcn/ui

### Auth Service (인증·권한)

**Responsibility:** 로그인·세션·역할 검증. @decasight.com 도메인 제한, 최초 비번 변경 강제.
**Key Interfaces:** Auth.js handlers, `auth()` 세션 조회, 미들웨어 보호
**Dependencies:** User 테이블(Prisma), bcrypt
**Technology Stack:** Auth.js v5 Credentials + JWT 세션

### Expense Service (사용 내역 처리)

**Responsibility:** 등록·환불·수정승인 시 필수 첨부 검증, 잔액/예산 거래내역 기록, 중복 의심 감지(FR22).
**Key Interfaces:** `createExpense`, `registerRefund`, `reviewEditRequest`
**Dependencies:** Domain Calc, Prisma, File Storage
**Technology Stack:** Server Actions + Zod 검증

### Domain Calc (계산 도메인 — 순수 함수)

**Responsibility:** 잔액·이월·소멸·일할·예산 산정. **DB 비의존, 100% 단위 테스트 대상.**
**Key Interfaces:** `rolloverPersonalSnack`, `rolloverCommonBudget`, `prorateOnHire`, `computeExpiringSoon`
**Dependencies:** 없음(순수)
**Technology Stack:** TypeScript 순수 함수, Vitest

### Scheduler (자동 처리)

**Responsibility:** 매월 1일 처리·정기 취합 트리거. 멱등·기록·재실행.
**Key Interfaces:** `/api/cron/monthly-rollover`, `/api/cron/purchase-batch`
**Dependencies:** Domain Calc, Prisma, CronJobLog
**Technology Stack:** 호스트/컨테이너 cron + 보안 Route Handler

### File Storage (증빙 저장)

**Responsibility:** 사진을 사내 디스크에 저장, 권한 검증 후 제공, 5년 보관.
**Key Interfaces:** 저장 유틸 / `/api/files/{id}`
**Dependencies:** Docker 볼륨, Auth
**Technology Stack:** Node fs + Next.js Route Handler 스트리밍

### Component Diagram

```mermaid
graph LR
    UI[Web UI] --> SA[Server Actions]
    UI --> AUTH[Auth Service]
    SA --> EXP[Expense Service]
    SA --> ADMIN[Admin Service]
    EXP --> CALC[Domain Calc 순수함수]
    EXP --> FS[File Storage]
    EXP --> P[(Prisma → PostgreSQL)]
    SCHED[Scheduler cron] --> CALC
    SCHED --> P
    AUTH --> P
    FS --> DISK[/사내 디스크/]
```

## External APIs

**없음 (N/A).** 카드사 자동 연동·외부 결제·외부 알림 연동은 MVP 범위에서 제외(PRD). 모든 데이터는 수동 입력이며, 외부 인터넷 연동이 없으므로 사내 폐쇄망에서 완전히 동작한다. (향후 Teams 알림 연동은 2차 검토 대상.)

## Core Workflows

### 사용 내역 등록 → 잔액 차감 (개인 간식비)

```mermaid
sequenceDiagram
    actor E as 직원(모바일)
    participant UI as 등록 화면
    participant SA as createExpense (Server Action)
    participant V as Zod 검증
    participant FS as File Storage
    participant DB as PostgreSQL(Prisma)

    E->>UI: 금액·일자·매장 입력 + 영수증·물품 사진 촬영
    UI->>SA: 등록 요청(폼 데이터)
    SA->>V: 필수값·카테고리별 첨부 검증
    alt 필수 누락(사진 등)
        V-->>UI: 등록 거부(임시저장 없음 — FR20)
    else 통과
        SA->>DB: 가용 잔액 조회(거래내역 합 − 예약)
        alt 잔액 초과
            SA-->>UI: 경고(등록 전 차단)
        else 정상
            SA->>FS: 사진 디스크 저장
            SA->>DB: 트랜잭션[Expense + Attachment + PersonalLedger(SPEND)]
            SA->>DB: 중복 의심 감지(같은 결제자·금액·일자·매장) → 경고
            DB-->>UI: 등록 완료, 내역·잔액 갱신
        end
    end
```

### 매월 1일 자동 처리 (멱등)

```mermaid
sequenceDiagram
    participant CRON as 서버 cron(KST 1일 00:05)
    participant API as /api/cron/monthly-rollover
    participant LOG as CronJobLog
    participant CALC as Domain Calc
    participant DB as PostgreSQL

    CRON->>API: POST (CRON_SECRET 헤더)
    API->>LOG: 이번 달 SUCCESS 기록 있나?
    alt 이미 처리됨
        API-->>CRON: 409 (중복 방지)
    else 미처리
        API->>LOG: RUNNING 기록
        API->>DB: 재직 인원 수 산정
        loop 각 직원
            API->>CALC: rolloverPersonalSnack(전월잔액)
            API->>DB: CARRYOVER/GRANT/EXPIRE 기록
        end
        API->>CALC: 회식비·공용비 공동예산 산정
        API->>DB: 공동예산 거래내역 기록
        alt 성공
            API->>LOG: SUCCESS(detail)
            API-->>CRON: 200
        else 실패
            API->>DB: 롤백
            API->>LOG: FAILED → 관리자 재실행 가능
            API-->>CRON: 500
        end
    end
```

## Database Schema

Prisma 스키마(`prisma/schema.prisma`)로 정의하며 Prisma Migrate로 관리한다. 핵심만 발췌(전체는 구현 시 확정).

```prisma
// datasource: PostgreSQL, generator: prisma-client-js
enum Role { EMPLOYEE ADMIN }
enum UserStatus { ACTIVE INACTIVE }
enum Category { PERSONAL_SNACK TEAM_DINNER COMMON_WELFARE }
enum ExpenseStatus { ACTIVE REFUNDED VOID }
enum LedgerType { GRANT CARRYOVER EXPIRE SPEND REFUND RESERVE RESERVE_RELEASE INITIAL_PRORATE }
enum BudgetLedgerType { GRANT CARRYOVER EXPIRE SPEND REFUND }
enum AttachmentType { RECEIPT PRODUCT }
enum RequestType { EDIT DELETE }
enum ReviewStatus { PENDING APPROVED REJECTED }
enum PurchaseStatus { REQUESTED BATCHED PURCHASED RECEIVED CANCELLED RETURNED }
enum CloseStatus { OPEN CLOSED }
enum JobType { MONTHLY_ROLLOVER PURCHASE_BATCH }
enum JobStatus { RUNNING SUCCESS FAILED }

model User {
  id                 String   @id @default(cuid())
  email              String   @unique
  name               String
  hashedPassword     String
  role               Role     @default(EMPLOYEE)
  hireDate           DateTime
  status             UserStatus @default(ACTIVE)
  mustChangePassword Boolean  @default(true)
  createdAt          DateTime @default(now())
  expenses           Expense[]        @relation("payer")
  personalLedger     PersonalLedger[]
  purchaseRequests   PurchaseRequest[]
  attendances        ExpenseAttendee[]
}

model Expense {
  id          String        @id @default(cuid())
  payerId     String
  payer       User          @relation("payer", fields: [payerId], references: [id])
  category    Category
  amount      Int
  paidAt      DateTime
  merchant    String
  items       String?
  memo        String?
  dinnerRound String?
  status      ExpenseStatus @default(ACTIVE)
  yearMonth   String        // "2026-05"
  createdAt   DateTime      @default(now())
  attachments Attachment[]
  attendees   ExpenseAttendee[]
  @@index([yearMonth, category])
  @@index([payerId, category])
}

model Attachment {
  id           String         @id @default(cuid())
  expenseId    String
  expense      Expense        @relation(fields: [expenseId], references: [id])
  type         AttachmentType
  filePath     String
  originalName String
  mimeType     String
  sizeBytes    Int
  createdAt    DateTime       @default(now())
}

model ExpenseAttendee {
  id        String  @id @default(cuid())
  expenseId String
  expense   Expense @relation(fields: [expenseId], references: [id])
  userId    String?
  user      User?   @relation(fields: [userId], references: [id])
  name      String
}

model PersonalLedger {
  id               String     @id @default(cuid())
  userId           String
  user             User       @relation(fields: [userId], references: [id])
  yearMonth        String
  type             LedgerType
  amount           Int        // 부호 있음
  relatedExpenseId String?
  relatedRequestId String?
  memo             String?
  createdAt        DateTime   @default(now())
  @@index([userId, yearMonth])
}

model CommonBudgetLedger {
  id               String           @id @default(cuid())
  category         Category         // TEAM_DINNER | COMMON_WELFARE
  yearMonth        String
  type             BudgetLedgerType
  amount           Int
  headcountAtGrant Int?
  relatedExpenseId String?
  memo             String?
  createdAt        DateTime         @default(now())
  @@index([category, yearMonth])
}

model PurchaseRequest {
  id              String         @id @default(cuid())
  requesterId     String
  requester       User           @relation(fields: [requesterId], references: [id])
  itemUrl         String
  quantity        Int
  estimatedAmount Int
  reservedAmount  Int
  status          PurchaseStatus @default(REQUESTED)
  batchId         String?
  createdAt       DateTime       @default(now())
}

model PurchaseBatch {
  id          String   @id @default(cuid())
  scheduledAt DateTime
  closedAt    DateTime?
  status      String   @default("OPEN")
  adminId     String?
  createdAt   DateTime @default(now())
}

model EditRequest {
  id              String       @id @default(cuid())
  expenseId       String
  requesterId     String
  type            RequestType
  reason          String
  proposedChanges Json?
  status          ReviewStatus @default(PENDING)
  reviewedById    String?
  reviewedAt      DateTime?
  createdAt       DateTime     @default(now())
}

model MonthlyClose {
  id           String      @id @default(cuid())
  yearMonth    String      @unique
  status       CloseStatus @default(OPEN)
  closedById   String?
  closedAt     DateTime?
}

model CronJobLog {
  id              String    @id @default(cuid())
  jobType         JobType
  targetYearMonth String
  status          JobStatus
  detail          Json?
  startedAt       DateTime  @default(now())
  finishedAt      DateTime?
  @@index([jobType, targetYearMonth])
}

model ScheduleConfig {
  id          String   @id @default("singleton")
  weekday     Int      @default(1)   // 0=일 ~ 6=토 (기본 월요일)
  cutoffTime  String   @default("11:00")
  updatedById String?
  updatedAt   DateTime @updatedAt
}
```

> **돈 계산은 정수(KRW)로만.** 부동소수점(`Float`) 금액 금지. 일할계산의 100원 절상도 정수 연산으로 처리한다.

## Frontend Architecture

### Component Organization

```text
app/
  (auth)/login/                 # 로그인
  (employee)/
    dashboard/                  # 개인 대시보드(잔액·게이지·소멸예정)
    expenses/new/               # 사용 내역 등록(카테고리별 동적 폼)
    expenses/                   # 내 내역
    common-budget/              # 공동 예산(전 직원 공유)
    purchases/                  # 온라인 구매 신청
  (admin)/
    settlement/                 # 월말 정산 대시보드
    employees/                  # 직원 관리
    edit-requests/              # 수정·삭제 승인
    purchase-batches/           # 취합·일괄 결제
components/
  ui/                           # shadcn/ui 기반 공통 컴포넌트
  dashboard/ expense-form/ ...  # 도메인 컴포넌트
```

### Component Template (예시)

```typescript
// 서버 컴포넌트 기본 — 데이터는 서버에서 직접 조회
export default async function DashboardPage() {
  const session = await auth();
  const summary = await getPersonalSummary(session.user.id); // 잔액·소멸예정
  return <DashboardCards summary={summary} />;
}
```

### State Management

- **서버 상태 우선:** 데이터는 서버 컴포넌트에서 조회하고, 변경은 Server Action 호출 후 `revalidatePath`로 갱신. 클라이언트 전역 상태 라이브러리는 기본적으로 두지 않는다.
- **클라이언트 상태 최소화:** 폼 입력 등 일시적 UI 상태만 `useState`. 꼭 필요한 전역 UI(토스트 등)에 한해 가벼운 Zustand 검토.

**State Management Patterns:**
- 변경 → Server Action → DB → revalidate → 재조회 (단방향, 단순)
- 낙관적 업데이트는 등록 폼 등 체감 속도가 중요한 곳만 선택 적용

### Routing Architecture

- App Router 폴더 기반 라우팅. `(employee)`/`(admin)` 그룹으로 권한 구획.
- **Protected Route:** `middleware.ts`에서 세션·역할 검사. 비로그인 → `/login`, 사원이 `(admin)` 접근 → 차단.

```typescript
// middleware.ts (개념)
export async function middleware(req) {
  const session = await auth();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (req.nextUrl.pathname.startsWith("/admin") && session.user.role !== "ADMIN")
    return NextResponse.redirect(new URL("/dashboard", req.url));
}
```

### Frontend Services Layer

별도 API 클라이언트(axios 등) 없이 **Server Action을 직접 import** 해 호출한다. 이것이 fetch/엔드포인트/타입 중복을 없애는 핵심 단순화다.

```typescript
// 사용 예 (클라이언트 컴포넌트)
"use client";
import { createExpense } from "@/app/(employee)/expenses/actions";
// <form action={createExpense}> 또는 startTransition(() => createExpense(data))
```

## Backend Architecture

### Service Architecture (Traditional server, not serverless)

Next.js를 **상시 구동 서버**(Docker 컨테이너)로 운영한다. 서버리스가 아니므로 cron·파일 디스크·DB 커넥션 풀을 자연스럽게 쓸 수 있다.

#### Server Action / Route 조직

```text
app/(employee)/expenses/actions.ts   # createExpense, registerRefund ...
app/(admin)/employees/actions.ts     # createEmployee, resetPassword ...
app/api/health/route.ts
app/api/cron/monthly-rollover/route.ts
app/api/cron/purchase-batch/route.ts
app/api/files/[id]/route.ts
lib/
  domain/                            # 순수 계산 함수(테스트 대상)
    personal-snack.ts common-budget.ts prorate.ts
  services/                          # 트랜잭션·오케스트레이션
    expense-service.ts rollover-service.ts
  db.ts                              # Prisma 싱글톤
  auth.ts                            # Auth.js 설정
  files.ts                           # 파일 저장/조회
```

#### Server Action 템플릿

```typescript
"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";

const Input = z.object({ amount: z.number().int().positive(), /* ... */ });

export async function createExpense(formData: FormData) {
  const user = await requireRole("EMPLOYEE");      // 권한 검증
  const data = Input.parse(extract(formData));     // 경계 검증
  assertMonthOpen(data.yearMonth);                 // 마감 월 차단
  return expenseService.create(user, data);        // 트랜잭션 처리
}
```

### Data Access Layer

```typescript
// lib/db.ts — Prisma 싱글톤 (개발 중 핫리로드 커넥션 누수 방지)
import { PrismaClient } from "@prisma/client";
export const db = globalThis.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.prisma = db;
```
- 모든 DB 접근은 `db`(Prisma) 경유. 잔액·예산 변경은 항상 **트랜잭션**(`db.$transaction`)으로 Expense + Ledger를 함께 기록해 정합성 보장.

### Authentication and Authorization

```mermaid
sequenceDiagram
    actor U as 사용자
    participant UI as 로그인 화면
    participant A as Auth.js (Credentials)
    participant DB as User 테이블
    U->>UI: 이메일(@decasight.com)+비번
    UI->>A: signIn
    A->>DB: 사용자 조회
    A->>A: bcrypt.compare(비번)
    alt 성공
        A-->>UI: JWT 세션(role 포함). mustChangePassword면 비번변경 유도
    else 실패
        A-->>UI: 명확한 오류 메시지
    end
```

```typescript
// lib/auth.ts — 권한 가드
export async function requireRole(role: Role) {
  const session = await auth();
  if (!session) throw new UnauthorizedError();
  if (role === "ADMIN" && session.user.role !== "ADMIN") throw new ForbiddenError();
  return session.user;
}
```
- 세션은 **JWT 전략**(DB 세션 테이블 불필요, 단순). role을 토큰에 포함.
- 조회 권한 분리(FR13): 개인 간식비 내역·사진은 본인 또는 관리자만. 모든 조회 쿼리·`/api/files`에서 강제.

## Unified Project Structure

```plaintext
welfare_tracker/
├── app/                         # Next.js App Router (화면 + 서버 로직)
│   ├── (auth)/                  # 로그인
│   ├── (employee)/              # 직원 화면 + actions.ts
│   ├── (admin)/                 # 관리자 화면 + actions.ts
│   └── api/                     # health, cron, files Route Handlers
├── components/                  # UI 컴포넌트 (ui/ = shadcn, 도메인 컴포넌트)
├── lib/
│   ├── domain/                  # 순수 계산 함수 (단위 테스트 대상)
│   ├── services/                # 트랜잭션·오케스트레이션
│   ├── db.ts auth.ts files.ts   # 인프라 유틸
│   └── types/                   # 공유 타입(Prisma 보완)
├── prisma/
│   ├── schema.prisma            # DB 스키마 단일 정의
│   ├── migrations/              # 마이그레이션 이력
│   └── seed.ts                  # 초기 관리자 계정 등 시드
├── tests/                       # Vitest (domain 단위·서비스 통합)
├── public/                      # 정적 자산(브랜드 로고 등)
├── docs/                        # prd.md, architecture.md, brief.md ...
│   └── assets/brand/            # 로고 원본
├── data/uploads/                # (Docker 볼륨 마운트) 영수증·물품 사진 — git 제외
├── docker-compose.yml           # 앱 + DB (+ cron) 정의
├── Dockerfile                   # Next.js 프로덕션 이미지
├── .env.example                 # 환경변수 템플릿
├── package.json
└── README.md                    # 비전공자용 실행·배포 절차
```

## Development Workflow

### Local Development Setup

#### Prerequisites
```bash
# Node.js 20 LTS, Docker Desktop 설치
node -v   # v20.x
docker -v
```

#### Initial Setup
```bash
npm install
cp .env.example .env                 # 환경변수 채우기
docker compose up -d db              # DB만 먼저 실행
npx prisma migrate dev               # 스키마 적용
npx prisma db seed                   # 초기 관리자 계정 생성
```

#### Development Commands
```bash
# 앱 개발 서버 (DB는 docker로 띄운 상태)
npm run dev

# 전체(앱+DB)를 docker로
docker compose up

# 테스트 (계산 로직 우선)
npm run test            # Vitest 전체
npm run test:domain     # 핵심 계산 단위 테스트
```

### Environment Configuration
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

## Deployment Architecture

### Deployment Strategy

**Frontend + Backend (단일 앱):**
- **Platform:** 사내 Docker 리눅스 서버
- **Build:** `next build` (Docker 멀티스테이지 빌드로 이미지 생성)
- **배포 방식:** `docker compose up -d --build` (앱 + DB 컨테이너)
- 영수증 디스크는 호스트 경로를 컨테이너에 볼륨 마운트(데이터 영속)

### CI/CD Pipeline

초기에는 **수동 배포 스크립트**로 충분하다(사내 단일 서버). git을 쓰면 추후 GitHub Actions로 자동화 가능.
```yaml
# (선택) 개념 예시 — 초기에는 서버에서 아래를 수동 실행해도 됨
# scripts/deploy.sh
#   git pull
#   docker compose build app
#   docker compose run --rm app npx prisma migrate deploy
#   docker compose up -d
```

### Environments

| Environment | URL | Backend URL | Purpose |
| --- | --- | --- | --- |
| Development | http://localhost:3100 | (동일 앱) | 로컬 개발 |
| Production | http://<사내서버 사설IP>:3100 | (동일 앱) | 사내 운영(VPN 외부접속) |

> 8명 규모이므로 별도 Staging 환경은 두지 않는다(필요 시 로컬로 검증). 단순함 우선.
> **포트 3100 고정:** 로컬에서 3000 포트를 다른 개발도구가 상시 점유하므로, 앱은 3000을 피해 **3100**으로 고정한다(`next dev/start -p 3100`, compose `3100:3100`). Story 1.1에서 확정.

### Backup and Recovery (백업·복구)

영수증 증빙은 「국세기본법」상 **5년 보관 의무**(NFR4)가 있고 데이터 유실 시 정산 신뢰가 무너지므로, 백업은 선택이 아니라 필수다. 구체 운영(주기·보관 위치)은 **수석님과 합의**해 확정한다.

- **데이터베이스:** 매일 1회 `pg_dump`로 덤프 → 앱 디스크와 **다른 위치/디스크**에 보관, 최근 N개 회전 보관. 예) `docker compose exec db pg_dump -U <user> welfare > backup/welfare_$(date +%F).sql`
- **첨부 파일(uploads 볼륨):** 사진이 저장된 호스트 디렉터리를 정기 복사(rsync/tar). DB 백업과 **동일 시점**으로 맞춰 정합성 유지.
- **보관:** 사내 정책에 따라 외부 유출 없이 사내 별도 저장소/디스크에 보관(클라우드 미사용). 5년 이상 보존.
- **복구 절차:** ① 컨테이너 정지 → ② DB 덤프 복원(`psql < backup.sql`) → ③ uploads 디렉터리 복원 → ④ `prisma migrate deploy`로 스키마 정합 확인 → ⑤ `/api/health` 확인. 절차는 README에 비전공자도 따라 할 수 있게 기록한다.
- **복구 리허설:** 분기 1회 백업본으로 복구가 실제로 되는지 점검(백업이 "존재"하는 것과 "복구되는" 것은 다름).

### Rollback (배포 롤백)

- **앱 롤백:** Docker 이미지에 버전 태그를 부여하고, 문제가 생기면 **직전 정상 태그로 재기동**(`docker compose up -d`에서 이미지 태그 교체). `latest` 단독 사용 금지.
- **DB 마이그레이션:** Prisma 마이그레이션은 **앞으로(deploy)만** 적용하며, 되돌리기는 위험하므로 배포 전 반드시 백업을 선행한다. 컬럼 삭제 등 파괴적 변경은 데이터 보존을 우선해 신중히 검토.

## Security and Performance

### Security Requirements

**Frontend Security:**
- 입력은 신뢰하지 않고 Server Action 경계에서 Zod 재검증(클라이언트 검증만 의존 금지)
- 첨부 사진은 정적 노출 금지 → 권한 검증 후 `/api/files`로만 제공

**Backend Security:**
- Input Validation: 모든 Server Action/Route 입력 Zod 검증
- 권한: `requireRole`로 사원/관리자 강제, 개인 데이터는 소유자/관리자만
- `/api/cron/*`는 `CRON_SECRET` 헤더 필수, 사내망 한정
- SQL 인젝션: Prisma 파라미터 바인딩(생 SQL 금지)
- 파일 업로드: 확장자·MIME·용량 제한, 저장 파일명은 서버 생성(경로 조작 방지)
- CSRF: Server Actions는 Next.js 내장 Origin 검증으로 보호. REST Route는 상태 변경에 세션/시크릿 검증.
- XSS: React 기본 이스케이프 사용, `dangerouslySetInnerHTML` 금지. 사용자 입력을 HTML로 렌더링하지 않는다.

**Authentication Security:**
- Token Storage: HttpOnly 쿠키(JWT 세션) — XSS로 토큰 탈취 방지
- Password: bcrypt 해시 저장, 최초 로그인 비번 변경 강제, 관리자 재발급
- 도메인 제한: @decasight.com 외 로그인 거부
- **로그인 시도 제한:** 동일 계정/IP의 연속 실패를 제한(예: 5회 실패 시 짧은 잠금/지연)해 무차별 대입을 완화. 소규모라 DB 카운터 기반의 단순 구현으로 충분.

**전송·저장 보안 (Transport & At-Rest) — 결정 필요:**
- **전송 암호화(HTTPS):** 사내망/VPN이 1차 경계지만, 비밀번호·증빙이 오가므로 **HTTPS 적용을 권장**한다. 사내 리버스 프록시(Nginx/Caddy)에 사내 CA 또는 자체 서명 인증서를 두는 방안을 수석님과 확정. (최소한 로그인·세션 쿠키는 `Secure` 속성 전제)
- **저장 암호화(At-Rest):** 증빙(영수증·물품 사진)과 DB는 사내 디스크에만 보관(유출 차단). 디스크 수준 암호화(LUKS 등) 필요 여부는 사내 보안 정책에 따라 수석님과 결정. MVP 기본은 "사내망+접근 통제+백업"으로 하되, 정책상 요구되면 디스크 암호화를 추가.

> 외부 인터넷 비연동 + 사내망/VPN 접근이라는 전제 자체가 강력한 보안 경계다. 위 HTTPS·디스크 암호화 2건은 **인프라 담당(수석님)과 합의해 확정**할 사항으로, 앱 코드보다 서버 구성에 가깝다.

### Performance Optimization

**Frontend:** 서버 컴포넌트로 초기 로드 최소화, 이미지 최적화(next/image), 모바일 우선 경량 UI.
**Backend:** 8명 규모라 응답시간 목표는 일상 작업 1초 내외로 충분. 잔액 조회는 거래내역 합산이지만 인덱스(`userId, yearMonth`)로 빠르게 처리. 데이터가 누적되면 월별 스냅샷 캐싱을 2차로 검토(현재 불필요).

## Testing Strategy

### Testing Pyramid
```text
        E2E (선택, 핵심 흐름만)
       /                    \
     통합 테스트(등록→차감, 1일처리)
    /                          \
 프론트 단위        백엔드/도메인 단위(최우선)
```

### Test Organization
```text
tests/
  domain/         # personal-snack, common-budget, prorate 계산 — 규정 예시값 검증
  services/       # 등록→차감, 환불→복원, 1일 자동처리(이월·소멸) 통합
  components/     # 핵심 화면 컴포넌트(대시보드·등록폼)
  e2e/            # (선택) 로그인→등록→대시보드 확인
```

### Test Examples

```typescript
// tests/domain/personal-snack.test.ts — 규정 3.2조 검증
import { rolloverPersonalSnack } from "@/lib/domain/personal-snack";

test("전월 25,000 + 20,000 지급 → 40,000 한도, 5,000 소멸", () => {
  expect(rolloverPersonalSnack({ previousBalance: 25000 }))
    .toEqual({ newBalance: 40000, expired: 5000 });
});

test("전월 10,000 + 20,000 → 30,000, 소멸 없음", () => {
  expect(rolloverPersonalSnack({ previousBalance: 10000 }))
    .toEqual({ newBalance: 30000, expired: 0 });
});
```
```typescript
// tests/domain/prorate.test.ts — 규정 7.1조 일할계산(100원 절상)
test("31일 중 12일 입사 → 입사일 포함 20일분, 100원 절상", () => {
  // 20000 * 20/31 = 12903.2 → 13000
  expect(prorateOnHire({ hireDay: 12, daysInMonth: 31 })).toBe(13000);
});
```

> 계산 로직이 틀리면 정산 신뢰가 무너지므로, **규정의 모든 예시값을 단위 테스트로 고정**한다. 이 테스트가 곧 규정 준수 증거다.

## Coding Standards

AI/비전공자 개발자가 지킬 **최소·핵심 규칙**만 정의한다.

### Critical Fullstack Rules

- **금액은 정수(KRW)만:** 금액에 `Float`/소수점 금지. 일할 절상도 정수 연산.
- **계산은 도메인 함수로:** 잔액·이월·소멸·일할·예산 계산을 화면/액션에 직접 쓰지 말고 `lib/domain/`의 순수 함수를 호출. 새 계산은 반드시 단위 테스트 동반.
- **잔액·예산은 거래내역으로:** 잔액 컬럼을 직접 수정 금지. 항상 Ledger 기록을 추가하고 합으로 계산.
- **변경은 트랜잭션으로:** Expense + Ledger(+Attachment)는 하나의 `db.$transaction`에서 함께 기록.
- **권한은 진입부에서:** 모든 Server Action/보호 Route 첫 줄에서 `requireRole`/세션 검증.
- **입력은 Zod로 검증:** 클라이언트 검증만 믿지 말고 서버 경계에서 재검증.
- **환경변수는 config로:** `process.env` 직접 접근 대신 `lib/config` 경유.
- **마감 월 보호:** 데이터 변경 전 해당 월이 CLOSED인지 확인.
- **규정이 기준:** 계산 규칙이 모호하면 추측하지 말고 규정 문서 조항을 확인.

### Naming Conventions

| Element | Frontend | Backend | Example |
| --- | --- | --- | --- |
| Components | PascalCase | - | `DashboardCards.tsx` |
| Hooks | camelCase + 'use' | - | `useExpenseForm.ts` |
| Server Actions | - | camelCase 동사 | `createExpense` |
| API Routes | - | kebab-case | `/api/monthly-rollover` |
| DB Tables/Models | - | PascalCase(Prisma) / snake 매핑 | `PersonalLedger` |
| 금액 변수 | camelCase, 단위 명시 | | `amountKrw`, `expiredKrw` |

## Error Handling Strategy

### Error Flow
```mermaid
sequenceDiagram
    participant UI
    participant SA as Server Action
    participant SVC as Service
    UI->>SA: 요청
    SA->>SVC: 처리
    alt 검증 실패/권한/비즈니스 규칙
        SVC-->>SA: AppError(code, 사용자 메시지)
        SA-->>UI: { ok:false, message } → 친절한 한국어 안내
    else 예기치 못한 오류
        SVC-->>SA: throw
        SA-->>UI: { ok:false, message:"잠시 후 다시 시도해주세요" } + 서버 로그
    end
```

### Error Response Format
```typescript
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string }; // message는 사용자용 한국어
```

### Frontend / Backend Error Handling
- **Frontend:** Server Action 결과의 `ok`를 보고 토스트/폼 오류로 한국어 안내. 사진 누락·잔액 초과 등은 등록 전 명확히 표시.
- **Backend:** 예측 가능한 실패는 `AppError`(코드+한국어 메시지), 예기치 못한 오류는 일반 메시지 + 서버 콘솔/감사 로그. 트랜잭션 실패 시 자동 롤백으로 잔액 불일치 방지.

## Monitoring and Observability

8명 규모에 맞춰 **최소 구성**:
- **헬스체크:** `/api/health`로 앱·DB 연결 확인
- **자동 처리 가시성 + 능동 알림 (NFR8):** `CronJobLog`에 매월 1일/취합 실행 결과(성공·실패·금액 detail) 기록. **수동으로 찾아보지 않아도 인지**되도록:
  - 관리자가 로그인하면 **최근 자동 처리가 FAILED이거나 이번 달 MONTHLY_ROLLOVER 기록이 아예 없으면 대시보드 상단에 빨간 경고 배너**를 표시한다.
  - 배너에서 **"지금 재실행" 버튼**으로 멱등 처리를 다시 트리거할 수 있다(중복 방지 로직이 보장).
  - (선택·2차) 사내 SMTP가 있으면 실패 시 관리자 이메일 발송. MVP는 화면 배너로 충분.
- **감사 로그:** 관리자의 수정·삭제·마감 등 중요한 변경 기록(누가·언제·무엇)
- **애플리케이션 로그:** Next.js 콘솔 로그를 Docker 로그로 수집

**Key Metrics:** 매월 1일 처리 성공 여부, 등록 누락 건수, 미해결 수정·삭제 요청 수. (외부 APM·메트릭 SaaS는 도입하지 않음.)

> 이 능동 알림(실패 배너 + 재실행 버튼)은 Epic 2(매월 1일 자동 처리) 구현 시 함께 만든다 — NFR8 "실패 시 관리자가 이를 인지하고 재실행"을 충족하기 위한 필수 요소.

## Checklist Results Report

아키텍트 체크리스트(architect-checklist) 전체 점검 결과 (2026-05-28, Winston).
프로젝트 유형: **Full-stack** (프론트엔드 섹션 포함 평가). 접근성(섹션 10)은 PRD가 "Accessibility: None"으로 명시 제외 → N/A.

### 종합 요약

- **아키텍처 준비도:** **HIGH** (개발 시작 가능)
- **차단 이슈(Blocker):** 없음
- **강점:** PRD 요구사항(FR1~23) 전부 기술적으로 커버, 계산 로직을 순수 함수+단위 테스트로 분리(고위험 영역 방어), AI 구현 적합성 우수, 단순함 원칙 일관 유지
- **개선 권고:** 운영 마감(operational polish) 수준의 5개 항목 — 아래 위험 평가 참고

### 섹션별 통과율

| # | 섹션 | 통과율 | 비고 |
| --- | --- | --- | --- |
| 1 | Requirements Alignment | 100% | FR/NFR/제약 모두 충족 |
| 2 | Architecture Fundamentals | 100% | 다이어그램·컴포넌트·패턴 명확 |
| 3 | Technical Stack & Decisions | 85% | 버전 핀 고정·DB 백업 절차 보강 필요 |
| 4 | Frontend Design | 90% | 소규모 내부 도구라 일부 의도적 경량화 |
| 5 | Resilience & Operational | 80% | cron 실패 알림·롤백 절차 보강 필요 |
| 6 | Security & Compliance | 85% | 전송 암호화(HTTPS)·로그인 시도 제한 명시 필요 |
| 7 | Implementation Guidance | 90% | git(소스 관리) 미구성 — git init 권고 |
| 8 | Dependency Management | 90% | 버전 전략(위 3과 동일) |
| 9 | AI Agent Suitability | 100% | 명확·예측가능·예시 충분 (강점) |
| 10 | Accessibility | N/A | PRD 명시 제외(기본 가독성만) |

### 위험 평가 (상위 5) — v1.1 반영 상태

1. **계산 정확성 (최상위 비즈니스 위험):** → ✅ **반영됨.** 규정 v1.0 전문과 전 공식 1:1 대조 완료, 일치 확인(Business Rules > 규정 대조 결과). 순수 함수 + 규정 예시값 단위 테스트로 방어. ⚠️ **남은 1건:** 일할계산 "입사일 포함 여부"(규정 "이후" vs PRD "포함") → 경영지원 확인 필요.
2. **cron 실패 가시성 (NFR8):** → ✅ **반영됨.** 관리자 로그인 시 실패/미실행 빨간 배너 + "지금 재실행" 버튼 설계 추가(Monitoring 섹션, Epic 2 구현).
3. **백업·복구 절차:** → ✅ **반영됨.** pg_dump 일일 백업 + uploads 볼륨 백업 + 복구 절차 + 분기 리허설 추가(Deployment > Backup and Recovery). 주기·위치는 수석님과 확정.
4. **버전 핀 고정:** → ✅ **반영됨.** 기술 표를 목표 버전으로 구체화 + lockfile 최종 기준 명시(Tech Stack).
5. **전송/저장 보안:** → ✅ **반영됨(결정 항목 명시).** HTTPS 권장·로그인 시도 제한·CSRF/XSS 추가. HTTPS 적용·디스크 암호화는 수석님과 확정할 인프라 결정으로 명시(Security).

### 남은 액션 (문서 외부 — 사람이 결정/실행)

- **개발 전:** 일할계산 "입사일 포함 여부" 경영지원 확인 / **git 저장소 초기화** / Story 1.1에서 lockfile로 정확 패치 버전 고정
- **수석님과 합의:** 백업 주기·보관 위치, HTTPS 적용 방식, 디스크 암호화 필요 여부
- **있으면 좋음:** 정식 컴포넌트 설계 시스템, 라우트 정의 표

### AI 구현 준비도

매우 양호. 컴포넌트 경계·파일 구조·명명 규칙·코드 템플릿·핵심 규칙이 명시되어 AI 에이전트가 추측 없이 구현 가능. 복잡도 핫스팟은 **계산 도메인**과 **매월 1일 자동 처리**이며, 둘 다 순수 함수·멱등 처리·단위 테스트로 방어 설계됨.
