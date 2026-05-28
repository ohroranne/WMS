# API Specification

API는 **Server Actions(주)** 와 **Route Handlers(보조)** 로 나뉜다. 대부분의 데이터 변경/조회는 타입 안전한 Server Action으로 호출하므로 별도 OpenAPI 스펙을 두지 않고 함수 시그니처가 곧 계약이다. 외부에서 호출되는 REST 엔드포인트만 아래에 명시한다.

## Server Actions (주요 — `app/**/actions.ts`)

| Action | 권한 | 설명 |
| --- | --- | --- |
| `createExpense(input)` | 직원 | 사용 내역 등록(카테고리별 필수 첨부 검증, 잔액/예산 차감) |
| `registerRefund(input)` | 직원 | 환불·취소 등록(잔액 복원) |
| `createPurchaseRequest(input)` | 직원 | 온라인 구매 신청(잔액 예약) |
| `confirmReceipt / reportNotReceived(id)` | 직원 | 수령 확인 / 미수령·반품(예약 확정 또는 복원) |
| `requestEdit / requestDelete(input)` | 직원 | 수정·삭제 요청 생성 |
| `reviewEditRequest(id, decision)` | 관리자 | 수정·삭제 요청 승인/반려 |
| `createEmployee / resetPassword / updateEmployee` | 관리자 | 직원 계정·비번·정보 관리 |
| `closeMonth / reopenMonth(yearMonth)` | 관리자 | 월 마감/해제 |
| `runPurchaseBatch / markBatchPaid(id)` | 관리자 | 정기 취합·일괄 결제 처리 |
| `updateScheduleConfig(input)` | 관리자 | 취합 일정 변경 |

## REST Route Handlers (`app/api/**/route.ts`)

```yaml
openapi: 3.0.0
info:
  title: 자율운영비 관리 시스템 Internal API
  version: 1.0.0
  description: 외부(cron·브라우저 직접 요청)에서 호출되는 최소 REST 엔드포인트
servers:
  - url: http://<사내서버>/api
    description: 사내망 / VPN 전용
paths:
  /health:
    get:
      summary: 헬스체크 (앱·DB 연결 확인)
      responses: { "200": { description: OK } }
  /cron/monthly-rollover:
    post:
      summary: 매월 1일 자동 처리 실행 (멱등). cron이 호출
      security: [ { cronSecret: [] } ]
      responses: { "200": { description: 처리 결과 }, "409": { description: 이미 처리됨 } }
  /cron/purchase-batch:
    post:
      summary: 온라인 구매 정기 취합 마감 처리. cron이 호출
      security: [ { cronSecret: [] } ]
      responses: { "200": { description: OK } }
  /files/{attachmentId}:
    get:
      summary: 첨부 이미지 제공(로그인·권한 검증 후 디스크에서 스트리밍)
      security: [ { sessionAuth: [] } ]
      responses: { "200": { description: 이미지 바이너리 }, "403": { description: 권한 없음 } }
```

> `/cron/*`는 헤더의 비밀키(`CRON_SECRET`)로만 호출 가능. `/files/*`는 세션 + 권한(개인 간식비 사진은 본인/관리자만) 검증 후 제공 — 사진을 정적 폴더로 직접 노출하지 않는다(NFR4 유출 방지).
