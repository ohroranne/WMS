# High Level Architecture

## Technical Summary

본 시스템은 **Next.js(App Router) 단일 애플리케이션 + PostgreSQL** 로 구성되는 풀스택 모놀리식 웹앱이다. 화면은 React 기반 반응형(모바일 우선) UI로 제공하고, 서버 로직은 Next.js의 **Server Actions**(데이터 변경)와 **Route Handlers**(헬스체크·파일 제공·cron 트리거)로 처리한다. 데이터 접근은 타입 안전 ORM인 **Prisma**를 통해 이뤄지며, 인증은 **Auth.js(NextAuth v5)** 의 이메일/비밀번호 방식으로 사원/관리자 권한을 구분한다. 앱과 DB는 **Docker Compose** 로 묶어 사내 리눅스 서버(사설 IP, 외부는 VPN)에 배포하고, 매월 1일 자동 처리(지급·이월·소멸)는 서버 **cron**이 보안 API를 호출하는 방식으로 KST 기준 실행된다. 이 단순한 2컨테이너(앱+DB) 구조는 "비용 0원·비전공자 유지보수·정합성 100%"라는 PRD 목표를 직접 달성한다.

## Platform and Infrastructure Choice

PRD의 Technical Assumptions(사내 Docker 자체 호스팅, 비용 0원, 외부 클라우드 미사용)는 **비협상 조건**이다. 따라서 일반적인 클라우드 옵션(Vercel+Supabase, AWS 등)은 검토 대상이 아니며, 사내 인프라 위에서 어떻게 단순하게 구성할지가 핵심이다.

**Platform:** 사내 Docker 리눅스 서버 (16GB RAM / 1TB / 수석님 관리) 위의 Docker Compose 자체 호스팅
**Key Services:**
- `app` 컨테이너 — Next.js 애플리케이션(웹 + 서버 로직)
- `db` 컨테이너 — PostgreSQL 16
- (선택) `cron` — 호스트 cron 또는 경량 스케줄러 컨테이너가 앱의 보안 API를 호출
- 영수증·물품 사진 — Docker 볼륨으로 마운트한 **사내 서버 디스크**에 저장(외부 유출 없음, 국세기본법 5년 보관 — NFR4)

**Deployment Host and Regions:** 사내 사설 IP 대역(단일 사내 서버). 리전 개념 없음. 외부(재택·출장) 접속은 VPN을 통해서만 허용(NFR2). 모든 시각 처리는 한국 표준시(KST, `TZ=Asia/Seoul`) 기준(NFR9).

## Repository Structure

**Structure:** 단일 저장소(Single Repository) — 하나의 Next.js 프로젝트
**Monorepo Tool:** 사용 안 함 (불필요)
**Package Organization:** 단일 Next.js 앱 내부를 폴더로 구획(`app/`, `lib/`, `components/`, `prisma/`)

> PRD는 "Monorepo"라고 표현했지만, 이는 *"프론트·백엔드·DB 스키마·배포 설정을 한 저장소에 둔다"* 는 의미다. Next.js 풀스택은 이미 한 프로젝트 안에 프론트와 백엔드가 함께 있으므로, Turborepo·Nx 같은 멀티패키지 모노레포 **도구는 도입하지 않는다**. 멀티패키지 구조는 빌드·의존성 관리 복잡도를 높여 비전공자 유지보수(NFR5)에 해롭다. 공유 타입은 별도 패키지 대신 앱 내 `lib/types`·Prisma 생성 타입으로 충분하다.

## High Level Architecture Diagram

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

## Architectural Patterns

- **Fullstack Monolith (풀스택 모놀리식):** Next.js 하나가 화면과 서버 로직을 모두 담당 - _Rationale:_ 8명 규모에서 마이크로서비스·서버리스는 과도한 복잡성. 단일 앱이 배포·디버깅·유지보수가 가장 단순(NFR5).
- **Server Actions 우선, Route Handler 보조:** 데이터 변경(등록·수정·승인)은 타입 안전한 Server Action으로, 외부에서 호출되는 엔드포인트(헬스체크·cron·파일 제공)만 Route Handler로 - _Rationale:_ Server Action은 프론트-백엔드 사이 수동 fetch/타입 중복을 없애 비전공자 실수를 줄인다.
- **Pure-Function Domain Layer (순수 함수 도메인 계층):** 잔액·이월·소멸·일할계산 등 핵심 계산을 DB와 분리된 순수 함수(`lib/domain/`)로 작성 - _Rationale:_ 규정 수치로 단위 테스트하기 쉽고, 계산 정확성(정합성 100%)을 코드로 보증. **이 프로젝트에서 가장 중요한 패턴.**
- **Ledger Pattern (원장/거래내역 누적):** 개인 잔액·공동 예산을 "현재 값" 컬럼이 아니라 **거래내역의 합**으로 표현 - _Rationale:_ 지급·사용·이월·소멸·환불·예약을 모두 추적 가능한 기록으로 남겨 정산 정합성과 감사 추적성을 확보. 잔액 불일치 사고를 원천 차단.
- **Repository via Prisma:** 데이터 접근은 Prisma Client로 단일화, 직접 SQL 금지 - _Rationale:_ 타입 안전·마이그레이션 관리·SQL 인젝션 방지.
- **Role-Based Access Control (RBAC):** 사원/관리자 역할을 미들웨어 + Server Action 진입부에서 일관 검증 - _Rationale:_ 권한 분리(FR13, 개인 간식비 본인만 조회 등)를 코드 한 곳에서 보증.
- **Idempotent Scheduled Jobs (멱등 스케줄 작업):** 매월 1일 자동 처리는 실행 기록(CronJobLog)을 확인해 중복 실행을 방지하고 재실행 가능 - _Rationale:_ 관리자 부재와 무관한 자동화 + 실패 시 안전한 재실행(NFR7, NFR8).
