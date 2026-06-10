# Testing Strategy

## Testing Pyramid
```text
        E2E (선택, 핵심 흐름만)
       /                    \
     통합 테스트(등록→차감, 1일처리)
    /                          \
 프론트 단위        백엔드/도메인 단위(최우선)
```

## Test Organization
```text
tests/
  domain/         # personal-snack, common-budget, prorate 계산 — 규정 예시값 검증
  services/       # 등록→차감, 환불→복원, 1일 자동처리(이월·소멸) 통합
  components/     # 핵심 화면 컴포넌트(대시보드·등록폼)
  e2e/            # (선택) 로그인→등록→대시보드 확인
```

## Test Examples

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

## 통합 테스트 실행 (실제 PostgreSQL)

통합 테스트는 `*.integration.test.ts` 접미사로 식별하며 개발 DB(`welfare`)와 분리된 **`welfare_test` DB**에서 실행한다. `npm run test:integration` 이 (a) `welfare_test` 멱등 생성, (b) 커밋된 마이그레이션 적용, (c) 각 테스트 전 전체 테이블 `TRUNCATE` 격리를 자동 수행하므로 매 실행이 동일한 깨끗한 상태에서 시작한다(deterministic). 반면 `npm test`(도메인 단위)는 **DB 무의존**으로 빠르게 돌며 통합 테스트를 제외한다. PostgreSQL 전용 기능(`pg_advisory_xact_lock`·enum·Json)에 의존하는 정합성 경로는 SQLite 로 우회할 수 없어 운영과 동일한 엔진에서 검증한다. [Story 3.2.1]
