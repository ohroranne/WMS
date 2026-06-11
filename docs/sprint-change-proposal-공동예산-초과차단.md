# Sprint Change Proposal — 공동 예산 초과 "차단" 전환 (규정 2026-06-08 반영)

| 항목 | 내용 |
| --- | --- |
| 작성일 | 2026-06-11 |
| 작성자 | Sarah (PO) — `*correct-course` |
| 트리거 | 직원 공유 갱신 규정(시행 2026-06-08)이 공동 예산 초과 정책을 "차단"으로 변경 |
| 기준 문서 | `자율운영비 운영 규정-2026.06.08.pdf` (단일 기준, 옛 v1.0 초안 대체) |
| 상호작용 모드 | Incremental (단계별 확인) |

---

## 1. 문제 요약 (Identified Issue)

직원에게 6/8 공유된 갱신 규정이 공동 예산 초과 결제 정책을 바꿨고, 코드·PRD가 이를 반영하지 못해 **회식비가 규정 위반 상태**다.

- **회식비(4.5조):** "가용 예산 범위를 **초과할 수 없다**" — 차단 명문화 + 옛 "대표 승인 별도 처리" 문구 **삭제**. → 현재 코드(경고만 + 대표 승인 안내)는 규정 위반.
- **공용 복지비(5.1조):** 명시적 "초과 불가" 문구는 **없음**. 단 사용자(규정 공유 주체) 결정으로 "예산 내에서만" 차단 적용. (다음 규정 개정 시 5.1조 명문화 권장.)
- **개인 간식비(3.9조):** 이미 차단 — 변경 없음.

### 분류
- 회식비 차단 = **「규정 반영(compliance)」** (규정이 차단을 명문화).
- 공용비 차단 = **「규정 명시 없음 + 사용자 정책 결정」**.

---

## 2. 결정적 제약 — 이월(carryover) 선행 필요

사용자 확인: **5월 실사용분이 있고, 5월 미사용분이 6월로 이월되어야 한다.**

- 그러나 앱은 **공동 예산 이월을 아직 계산하지 못한다**(이월·소멸 자동 처리 = Story 3.4, 미구현). 현재 잔액 = "이번 달 GRANT − 이번 달 SPEND" 한 달치뿐. → 6월 표시 예산이 **이월분만큼 과소**.
- 이 상태에서 차단을 켜면 **이월된 예산으로 쓸 수 있는 정당한 지출까지 과차단**된다(과차단 = 정확히 5월 이월분 크기).
- 또한 FR18은 이미 잔액을 **"전월 이월분 포함"** 으로 요구하므로, 이월 미반영은 차단과 무관하게 이미 FR18 미충족 상태다.

**∴ "예산 내에서만 결제" 목표는 '예산을 정확히(이월 포함) 계산'을 전제로 한다. → 이월(3.4)을 차단보다 먼저 구현한다.** (사용자 결정 2026-06-11)

---

## 3. 에픽 영향 (Epic Impact)

- **Epic 3** 내부 정정·순서 조정. 신규 에픽·에픽 무효화 없음.
- **Story 3.4(이월·소멸)** = 차단의 선행 전제로 확정(원래 예정 스토리, 우선순위 상향).
- **신규 Story 3.5(공동 예산 초과 차단)** = 3.4 의존.
- 개인 간식비(Epic 2) 산출물은 무관·무변경.

---

## 4. 권고 경로 (Recommended Path) — 3단계

### Phase 0 — 즉시 정정 (의존성 없음)
- 회식비 **"대표 승인 별도 처리" 문구 제거** (규정에서 삭제된, 존재하지 않는 절차 안내). 초과 시 동작은 3.5 전까지 **경고 유지(중립 문구)**.
  - [team-dinner/actions.ts](app/(shared)/expenses/team-dinner/actions.ts) L189·263, [TeamDinnerExpenseForm.tsx](components/expenses/TeamDinnerExpenseForm.tsx) L97·103·181
- 참조 문서 **즉시 정확화**(3.4 개발 오도 방지):
  - [business-rules…규정-기반-핵심-로직.md](docs/architecture/business-rules-and-calculation-logic-규정-기반-핵심-로직.md) L27(회식비 4.5)·L41(3.9조) → 6/8 규정 기준 "초과 차단"으로 갱신, 공용비 절·규정 대조 결과 갱신.

### Phase 1 — Story 3.4 (공동 예산 이월·소멸 자동 처리)
- 회식비·공용비의 **CARRYOVER 기록**(+ 회식비 인당 40,000 EXPIRE, 공용비 소멸 없음). 잔액 = 이월 포함으로 정확화 → FR18 "전월 이월분 포함" 충족.
- 산정 기준: 새 규정 4.6조(회식비 인당 환산 40,000 초과 소멸)·5.1조(공용비 이월·소멸 없음).

### Phase 2 — Story 3.5 (공동 예산 초과 차단)
- 회식비·공용비 등록 시 `exceedsCommonBudget(balance, amount)`(기존 도메인 함수 재사용) 판정 → **초과면 차단**(`{ ok:false }`, 레코드 0건). 클라이언트는 **빨간 차단 안내 + Submit 비활성화**.
- 잔액은 Phase 1(이월 포함) 결과를 사용 → 과차단 없음.
- 동시성: 트랜잭션 내부 음수 잔액 재검증(또는 advisory lock) 추가 권장(개인 간식비 패턴 답습).

---

## 5. 산출물별 수정 내역 (Artifact Adjustments)

| 산출물 | 변경 | Phase |
| --- | --- | --- |
| [requirements.md](docs/prd/requirements.md) FR18 | "…예산 초과 시 **경고한다**" → "…가용 예산을 **초과하는 등록은 차단한다**(개인 간식비와 동일)" | 2 (또는 0 문서) |
| [business-rules…](docs/architecture/business-rules-and-calculation-logic-규정-기반-핵심-로직.md) | 회식비 4.5·3.9조·공용비 5.1·규정 대조 결과 → 6/8 차단 기준 갱신 | 0 |
| [team-dinner/actions.ts](app/(shared)/expenses/team-dinner/actions.ts) | "대표 승인" 문구 제거(P0) → 초과 차단(`ok:false`)(P2) | 0 → 2 |
| [TeamDinnerExpenseForm.tsx](components/expenses/TeamDinnerExpenseForm.tsx) | 앰버 문구 중립화(P0) → 빨강 차단 + Submit 비활성화(P2) | 0 → 2 |
| [common-welfare/actions.ts](app/(shared)/expenses/common-welfare/actions.ts) | 초과 차단(`ok:false`), 성공 초과 안내 제거 | 2 |
| [CommonWelfareExpenseForm.tsx](components/expenses/CommonWelfareExpenseForm.tsx) | 앰버 경고 → 빨강 차단 + Submit 비활성화 | 2 |
| 통합 테스트 2종 | 초과 케이스 기대값 반전(`ok:false`·레코드 0건·잔액 불변) | 2 |
| [3.2](docs/stories/3.2.story.md)·[3.3](docs/stories/3.3.story.md) AC4 | 정정 스토리로 superseded 됨을 Change Log 기록(임의 Done 변경 없음) | 2 |

> 도메인 함수 `exceedsCommonBudget` 시그니처·동작 무변경(재사용). 신규 도메인 함수·마이그레이션 없음(이월용 로직은 3.4가 도입).

---

## 6. MVP 영향
범위·일정 영향 경미. 신규 기능이 아니라 기존 동작 정정 + 예정 스토리(3.4) 우선순위 상향.

---

## 7. 에이전트 핸드오프 (Agent Handoff)
1. **PO Sarah** — 본 제안서 승인 확보 ✅(2026-06-11).
2. **→ SM Bob** — Phase 1 **Story 3.4 초안** 작성(차단 선행 전제). Phase 0 즉시 정정은 3.4 착수 시 함께 처리하거나 별도 micro-fix.
3. **→ PO 검증 게이트** — Critical/Should-Fix 0건까지(수석님 지침).
4. **→ Dev James** — 구현·테스트. 이후 **Story 3.5(차단)** 동일 사이클.
