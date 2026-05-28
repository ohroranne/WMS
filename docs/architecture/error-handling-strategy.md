# Error Handling Strategy

## Error Flow
```mermaid
sequenceDiagram
    participant UI
    participant SA as Server Action
    participant SVC as Service
    UI->>SA: 요청
    SA->>SVC: 처리
    alt 검증 실패/권한/비즈니스 규칙
        SVC-->>SA: AppError(code, 사용자 메시지)
        SA-->>UI: { ok:false, message } → 친절한 한국어 안내
    else 예기치 못한 오류
        SVC-->>SA: throw
        SA-->>UI: { ok:false, message:"잠시 후 다시 시도해주세요" } + 서버 로그
    end
```

## Error Response Format
```typescript
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string }; // message는 사용자용 한국어
```

## Frontend / Backend Error Handling
- **Frontend:** Server Action 결과의 `ok`를 보고 토스트/폼 오류로 한국어 안내. 사진 누락·잔액 초과 등은 등록 전 명확히 표시.
- **Backend:** 예측 가능한 실패는 `AppError`(코드+한국어 메시지), 예기치 못한 오류는 일반 메시지 + 서버 콘솔/감사 로그. 트랜잭션 실패 시 자동 롤백으로 잔액 불일치 방지.
