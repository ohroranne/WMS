# Backend Architecture

## Service Architecture (Traditional server, not serverless)

Next.js를 **상시 구동 서버**(Docker 컨테이너)로 운영한다. 서버리스가 아니므로 cron·파일 디스크·DB 커넥션 풀을 자연스럽게 쓸 수 있다.

### Server Action / Route 조직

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

### Server Action 템플릿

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

## Data Access Layer

```typescript
// lib/db.ts — Prisma 싱글톤 (개발 중 핫리로드 커넥션 누수 방지)
import { PrismaClient } from "@prisma/client";
export const db = globalThis.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.prisma = db;
```
- 모든 DB 접근은 `db`(Prisma) 경유. 잔액·예산 변경은 항상 **트랜잭션**(`db.$transaction`)으로 Expense + Ledger를 함께 기록해 정합성 보장.

## Authentication and Authorization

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
