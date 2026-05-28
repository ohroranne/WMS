# Security and Performance

## Security Requirements

**Frontend Security:**
- 입력은 신뢰하지 않고 Server Action 경계에서 Zod 재검증(클라이언트 검증만 의존 금지)
- 첨부 사진은 정적 노출 금지 → 권한 검증 후 `/api/files`로만 제공

**Backend Security:**
- Input Validation: 모든 Server Action/Route 입력 Zod 검증
- 권한: `requireRole`로 사원/관리자 강제, 개인 데이터는 소유자/관리자만
- `/api/cron/*`는 `CRON_SECRET` 헤더 필수, 사내망 한정
- SQL 인젝션: Prisma 파라미터 바인딩(생 SQL 금지)
- 파일 업로드: 확장자·MIME·용량 제한, 저장 파일명은 서버 생성(경로 조작 방지)
- CSRF: Server Actions는 Next.js 내장 Origin 검증으로 보호. REST Route는 상태 변경에 세션/시크릿 검증.
- XSS: React 기본 이스케이프 사용, `dangerouslySetInnerHTML` 금지. 사용자 입력을 HTML로 렌더링하지 않는다.

**Authentication Security:**
- Token Storage: HttpOnly 쿠키(JWT 세션) — XSS로 토큰 탈취 방지
- Password: bcrypt 해시 저장, 최초 로그인 비번 변경 강제, 관리자 재발급
- 도메인 제한: @decasight.com 외 로그인 거부
- **로그인 시도 제한:** 동일 계정/IP의 연속 실패를 제한(예: 5회 실패 시 짧은 잠금/지연)해 무차별 대입을 완화. 소규모라 DB 카운터 기반의 단순 구현으로 충분.

**전송·저장 보안 (Transport & At-Rest) — 결정 필요:**
- **전송 암호화(HTTPS):** 사내망/VPN이 1차 경계지만, 비밀번호·증빙이 오가므로 **HTTPS 적용을 권장**한다. 사내 리버스 프록시(Nginx/Caddy)에 사내 CA 또는 자체 서명 인증서를 두는 방안을 수석님과 확정. (최소한 로그인·세션 쿠키는 `Secure` 속성 전제)
- **저장 암호화(At-Rest):** 증빙(영수증·물품 사진)과 DB는 사내 디스크에만 보관(유출 차단). 디스크 수준 암호화(LUKS 등) 필요 여부는 사내 보안 정책에 따라 수석님과 결정. MVP 기본은 "사내망+접근 통제+백업"으로 하되, 정책상 요구되면 디스크 암호화를 추가.

> 외부 인터넷 비연동 + 사내망/VPN 접근이라는 전제 자체가 강력한 보안 경계다. 위 HTTPS·디스크 암호화 2건은 **인프라 담당(수석님)과 합의해 확정**할 사항으로, 앱 코드보다 서버 구성에 가깝다.

## Performance Optimization

**Frontend:** 서버 컴포넌트로 초기 로드 최소화, 이미지 최적화(next/image), 모바일 우선 경량 UI.
**Backend:** 8명 규모라 응답시간 목표는 일상 작업 1초 내외로 충분. 잔액 조회는 거래내역 합산이지만 인덱스(`userId, yearMonth`)로 빠르게 처리. 데이터가 누적되면 월별 스냅샷 캐싱을 2차로 검토(현재 불필요).
