# Coding Standards

AI/비전공자 개발자가 지킬 **최소·핵심 규칙**만 정의한다.

## Critical Fullstack Rules

- **금액은 정수(KRW)만:** 금액에 `Float`/소수점 금지. 일할 절상도 정수 연산.
- **계산은 도메인 함수로:** 잔액·이월·소멸·일할·예산 계산을 화면/액션에 직접 쓰지 말고 `lib/domain/`의 순수 함수를 호출. 새 계산은 반드시 단위 테스트 동반.
- **잔액·예산은 거래내역으로:** 잔액 컬럼을 직접 수정 금지. 항상 Ledger 기록을 추가하고 합으로 계산.
- **변경은 트랜잭션으로:** Expense + Ledger(+Attachment)는 하나의 `db.$transaction`에서 함께 기록.
- **권한은 진입부에서:** 모든 Server Action/보호 Route 첫 줄에서 `requireRole`/세션 검증.
- **입력은 Zod로 검증:** 클라이언트 검증만 믿지 말고 서버 경계에서 재검증.
- **환경변수는 config로:** `process.env` 직접 접근 대신 `lib/config` 경유.
- **마감 월 보호:** 데이터 변경 전 해당 월이 CLOSED인지 확인.
- **규정이 기준:** 계산 규칙이 모호하면 추측하지 말고 규정 문서 조항을 확인.

## Naming Conventions

| Element | Frontend | Backend | Example |
| --- | --- | --- | --- |
| Components | PascalCase | - | `DashboardCards.tsx` |
| Hooks | camelCase + 'use' | - | `useExpenseForm.ts` |
| Server Actions | - | camelCase 동사 | `createExpense` |
| API Routes | - | kebab-case | `/api/monthly-rollover` |
| DB Tables/Models | - | PascalCase(Prisma) / snake 매핑 | `PersonalLedger` |
| 금액 변수 | camelCase, 단위 명시 | | `amountKrw`, `expiredKrw` |
