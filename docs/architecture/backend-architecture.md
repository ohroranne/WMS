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
// lib/auth.ts — 권한 가드 (Story 1.3 구현). 보호 서버 컴포넌트/Server Action 첫 줄에서 호출.
export async function requireUser() {
  const session = await auth();
  if (!session?.user) redirect("/login");                          // 비로그인 → 로그인 화면
  return session.user;
}
export async function requireRole(role: Role) {
  const user = await requireUser();
  if (!hasRequiredRole(user.role, role)) redirect("/dashboard");   // 권한 부족 → 사원 대시보드
  return user;
}
```
- 가드는 예외를 던지지 않고 **`redirect()`로 적절한 화면으로 보낸다**(권한 부족 시 민감정보 노출 없이 자연스러운 이동). 역할 규칙은 `lib/domain/role.ts`의 순수 함수 `hasRequiredRole`로 분리해 단위 테스트로 고정한다.
- **3중 방어:** 미들웨어(세션 유무, 엣지) → `(admin)/layout.tsx`(역할) → `requireRole`(액션/서버 진입부). 클라이언트 메뉴 숨김은 보조일 뿐, 실제 차단은 항상 서버에서 강제.
- 세션은 **JWT 전략**(DB 세션 테이블 불필요, 단순). role을 토큰에 포함.
- 조회 권한 분리(FR13): 개인 간식비 내역·사진은 본인 또는 관리자만. 모든 조회 쿼리·`/api/files`에서 강제.
