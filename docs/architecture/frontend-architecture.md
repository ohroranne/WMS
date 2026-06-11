# Frontend Architecture

## Component Organization

```text
app/
  (auth)/login/                 # 로그인
  (shared)/
    common-budget/              # 공동 예산(직원·관리자 모두 접근 — 공유 조회)
    expenses/team-dinner/       # 회식비 등록·공유 조회(직원·관리자 공유, Story 3.2)
    expenses/common-welfare/    # 공용 복지비 등록·공유 조회(직원·관리자 공유, Story 3.3)
  (employee)/
    dashboard/                  # 개인 대시보드(잔액·게이지·소멸예정)
    expenses/new/               # 사용 내역 등록(카테고리별 동적 폼)
    expenses/                   # 내 내역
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

> **라우트 그룹 가드 규칙(Story 3.1 결정):** `(employee)/layout.tsx` 는 admin 을 `/admin` 으로 강제 리다이렉트한다. 직원·관리자 공유 화면은 `(employee)` 가 아니라 **`(shared)/` 그룹**에 둔다. `(shared)/layout.tsx` 는 `requireUser()` 만 수행하고 역할 분기를 두지 않는다.

## Component Template (예시)

```typescript
// 서버 컴포넌트 기본 — 데이터는 서버에서 직접 조회
export default async function DashboardPage() {
  const session = await auth();
  const summary = await getPersonalSummary(session.user.id); // 잔액·소멸예정
  return <DashboardCards summary={summary} />;
}
```

## State Management

- **서버 상태 우선:** 데이터는 서버 컴포넌트에서 조회하고, 변경은 Server Action 호출 후 `revalidatePath`로 갱신. 클라이언트 전역 상태 라이브러리는 기본적으로 두지 않는다.
- **클라이언트 상태 최소화:** 폼 입력 등 일시적 UI 상태만 `useState`. 꼭 필요한 전역 UI(토스트 등)에 한해 가벼운 Zustand 검토.

**State Management Patterns:**
- 변경 → Server Action → DB → revalidate → 재조회 (단방향, 단순)
- 낙관적 업데이트는 등록 폼 등 체감 속도가 중요한 곳만 선택 적용

## Routing Architecture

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

## Frontend Services Layer

별도 API 클라이언트(axios 등) 없이 **Server Action을 직접 import** 해 호출한다. 이것이 fetch/엔드포인트/타입 중복을 없애는 핵심 단순화다.

```typescript
// 사용 예 (클라이언트 컴포넌트)
"use client";
import { createExpense } from "@/app/(employee)/expenses/actions";
// <form action={createExpense}> 또는 startTransition(() => createExpense(data))
```
