# Components

풀스택 전반의 주요 논리 컴포넌트다.

## Web UI (화면 계층)

**Responsibility:** 직원·관리자 화면 렌더링. 모바일 우선 반응형, 카드형 대시보드, 단계 최소화 등록 폼, 모바일 카메라 호출.

**Key Interfaces:**
- 직원: 대시보드 / 사용 내역 등록 / 공동 예산 / 온라인 구매 신청
- 관리자: 정산 대시보드 / 직원 관리 / 수정·삭제 승인 / 취합·결제

**Dependencies:** Server Actions, Auth 세션
**Technology Stack:** Next.js App Router(React 19), Tailwind, shadcn/ui

## Auth Service (인증·권한)

**Responsibility:** 로그인·세션·역할 검증. @decasight.com 도메인 제한, 최초 비번 변경 강제.
**Key Interfaces:** Auth.js handlers, `auth()` 세션 조회, 미들웨어 보호
**Dependencies:** User 테이블(Prisma), bcrypt
**Technology Stack:** Auth.js v5 Credentials + JWT 세션

## Expense Service (사용 내역 처리)

**Responsibility:** 등록·환불·수정승인 시 필수 첨부 검증, 잔액/예산 거래내역 기록, 중복 의심 감지(FR22).
**Key Interfaces:** `createExpense`, `registerRefund`, `reviewEditRequest`
**Dependencies:** Domain Calc, Prisma, File Storage
**Technology Stack:** Server Actions + Zod 검증

## Domain Calc (계산 도메인 — 순수 함수)

**Responsibility:** 잔액·이월·소멸·일할·예산 산정. **DB 비의존, 100% 단위 테스트 대상.**
**Key Interfaces:** `rolloverPersonalSnack`, `rolloverCommonBudget`, `prorateOnHire`, `computeExpiringSoon`
**Dependencies:** 없음(순수)
**Technology Stack:** TypeScript 순수 함수, Vitest

## Scheduler (자동 처리)

**Responsibility:** 매월 1일 처리·정기 취합 트리거. 멱등·기록·재실행.
**Key Interfaces:** `/api/cron/monthly-rollover`, `/api/cron/purchase-batch`
**Dependencies:** Domain Calc, Prisma, CronJobLog
**Technology Stack:** 호스트/컨테이너 cron + 보안 Route Handler

## File Storage (증빙 저장)

**Responsibility:** 사진을 사내 디스크에 저장, 권한 검증 후 제공, 5년 보관.
**Key Interfaces:** 저장 유틸 / `/api/files/{id}`
**Dependencies:** Docker 볼륨, Auth
**Technology Stack:** Node fs + Next.js Route Handler 스트리밍

## Component Diagram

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
