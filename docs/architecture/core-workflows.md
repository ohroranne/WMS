# Core Workflows

## 사용 내역 등록 → 잔액 차감 (개인 간식비)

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

## 매월 1일 자동 처리 (멱등)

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
