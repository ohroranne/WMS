# Data Models

PRD 요구사항에서 도출한 핵심 엔티티(개념 모델)다. 프론트와 백엔드가 Prisma 생성 타입으로 공유한다. 모든 **금액은 정수 KRW**(원 단위, 소수점 없음)로 저장한다.

> **설계 핵심:** 개인 잔액과 공동 예산은 "현재 금액" 한 칸으로 저장하지 않고, **거래내역(Ledger)의 합**으로 계산한다. 지급·사용·이월·소멸·환불·예약 하나하나가 기록으로 남아야 정산이 100% 맞아떨어지고, 나중에 "왜 이 잔액이지?"를 추적할 수 있기 때문이다.

## User (직원 / 사용자)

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

### Relationships
- 1:N Expense (결제자로서 등록한 사용 내역)
- 1:N PersonalLedger (개인 간식비 거래내역)
- 1:N PurchaseRequest (온라인 구매 신청)
- 1:N ExpenseAttendee (회식 참석자로 포함)

## Expense (사용 내역)

**Purpose:** 모든 카테고리(개인 간식비·회식비·공용 복지비)의 결제 1건. 공통 항목 + 카테고리별 추가 입력.

**Key Attributes:**
- id, payerId(결제자=User), category: enum(PERSONAL_SNACK, TEAM_DINNER, COMMON_WELFARE)
- amount: int (원), paidAt: Date (결제 일자), merchant: string (매장), items: string (품목), memo: string?
- dinnerRound: string? (회식 회차, "○월 제○회 회식" — 회식비만)
- status: enum(ACTIVE, REFUNDED, VOID) - 환불/취소 반영
- yearMonth: string (정산·마감 기준, "2026-05")
- createdAt

### Relationships
- N:1 User(payer)
- 1:N Attachment (영수증/물품 사진)
- 1:N ExpenseAttendee (회식 참석자 — 회식비만)

## Attachment (첨부 사진)

**Purpose:** 영수증·물품 사진 등 증빙. 사내 디스크에 파일로 저장하고 경로만 DB에 기록.

**Key Attributes:**
- id, expenseId, type: enum(RECEIPT, PRODUCT)
- filePath: string (사내 디스크 상대경로), originalName, mimeType, sizeBytes, createdAt

### Relationships
- N:1 Expense

## ExpenseAttendee (회식 참석자)

**Purpose:** 회식비 참석자 명단(규정 4.4조 필수).

**Key Attributes:**
- id, expenseId, userId? (등록 직원 연결), name (직원 아닌 참석자 대비 이름 보관)

### Relationships
- N:1 Expense, N:1 User(optional)

## PersonalLedger (개인 간식비 거래내역)

**Purpose:** 개인 간식비 잔액의 단일 진실. 잔액 = 해당 직원 거래내역 합. 사용 가능 잔액 = 거래내역 합 − 예약(보류)액.

**Key Attributes:**
- id, userId, yearMonth
- type: enum(GRANT 지급, CARRYOVER 이월, EXPIRE 소멸, SPEND 사용, REFUND 환불, RESERVE 예약, RESERVE_RELEASE 예약해제, INITIAL_PRORATE 입사월 일할지급)
- amount: int (부호 있음 — 지급/이월/환불/예약해제 +, 사용/소멸/예약 −)
- relatedExpenseId?, relatedRequestId?, memo, createdAt

### Relationships
- N:1 User

## CommonBudgetLedger (공동 예산 거래내역)

**Purpose:** 회식비·공용 복지비의 회사 단위 공동 예산. 카테고리별 잔액 = 거래내역 합. 개인에게 귀속되지 않음.

**Key Attributes:**
- id, category: enum(TEAM_DINNER, COMMON_WELFARE), yearMonth
- type: enum(GRANT, CARRYOVER, EXPIRE, SPEND, REFUND)
- amount: int (부호 있음), headcountAtGrant: int? (지급 시점 재직 인원 기록), relatedExpenseId?, memo, createdAt

## PurchaseRequest (온라인 구매 신청)

**Purpose:** 개인 간식비 온라인 구매 신청·예약·결제·수령 추적(규정 3.4조).

**Key Attributes:**
- id, requesterId, itemUrl, quantity, estimatedAmount: int
- status: enum(REQUESTED, BATCHED, PURCHASED, RECEIVED, CANCELLED, RETURNED)
- reservedAmount: int, batchId?, createdAt

### Relationships
- N:1 User(requester), N:1 PurchaseBatch(optional)

## PurchaseBatch (정기 취합)

**Purpose:** 관리자가 정기 일정에 신청을 모아 일괄 결제.

**Key Attributes:**
- id, scheduledAt, closedAt?, status: enum(OPEN, CLOSED, PAID), adminId?, createdAt
- 1:N Attachment (결제 영수증/주문 내역)

## EditRequest (수정·삭제 요청)

**Purpose:** 직원이 본인 내역 수정·삭제를 요청하고 관리자가 승인(FR16). 직원은 직접 수정·삭제 불가.

**Key Attributes:**
- id, expenseId, requesterId, type: enum(EDIT, DELETE), reason
- proposedChanges: Json? (수정 시 제안 값), status: enum(PENDING, APPROVED, REJECTED)
- reviewedById?, reviewedAt?, createdAt

## MonthlyClose (월 마감)

**Purpose:** 정산 끝난 월을 잠금(FR15). 마감 월은 등록·수정·삭제 차단.

**Key Attributes:**
- id, yearMonth (고유), status: enum(OPEN, CLOSED; 행은 마감 시 생성되므로 기본 CLOSED), closedById?, closedAt?
- 해제(reopen) 감사: reopenedById?, reopenedAt? (Story 5.3 AC6 — 마감 해제 시 누가·언제 기록), createdAt, updatedAt

## CronJobLog (자동 처리 실행 기록)

**Purpose:** 매월 1일 처리·정기취합의 성공/실패 기록과 멱등성·재실행 근거(NFR8).

**Key Attributes:**
- id, jobType: enum(MONTHLY_ROLLOVER, PURCHASE_BATCH), targetYearMonth
- status: enum(RUNNING, SUCCESS, FAILED), detail: Json?, startedAt, finishedAt?

## ScheduleConfig (정기 취합 일정 설정)

**Purpose:** 온라인 구매 취합 요일·마감 시각(관리자 변경 가능, 규정 3.4조).

**Key Attributes:**
- id (단일 행), weekday: int(0~6), cutoffTime: string("11:00"), updatedById?, updatedAt
