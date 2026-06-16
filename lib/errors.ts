// 예측 가능한 비즈니스 규칙 실패를 표현하는 공용 에러 타입.
// (architecture/error-handling-strategy.md "AppError(코드+한국어 메시지)" 패턴)
//
// 서비스/도메인 레이어에서 throw 하고, Server Action 이 `instanceof AppError` 로 잡아
// ActionResult({ ok:false, message })로 변환한다. message 는 항상 사용자용 한국어다.
// code 는 분기·로깅·테스트 식별용(예: "MONTH_CLOSED").
export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}
