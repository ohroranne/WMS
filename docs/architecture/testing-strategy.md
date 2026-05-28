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
