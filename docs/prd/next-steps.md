# Next Steps

## UX Expert Prompt

UX 전문가(`/ux-expert`)에게: 본 PRD(docs/prd.md)를 입력으로 프런트엔드 UI/UX 명세를 작성해 주세요. "덜 번거롭게" 원칙(입력 1분 이내, 모바일 우선)과 데카사이트 브랜드(네이비 `#01366C` / 블루 `#0090D6` / 시안 `#5BCCF6`, 로고 `docs/assets/brand/`)를 반영하고, "User Interface Design Goals"의 핵심 화면 8종에 대한 사용자 흐름과 와이어프레임 방향을 구체화해 주세요.

## Architect Prompt

아키텍트(`/architect`)에게: 본 PRD(docs/prd.md)를 입력으로 아키텍처 문서를 작성해 주세요. "Technical Assumptions"의 제약(사내 Docker 자체 호스팅, Next.js + PostgreSQL + Auth.js 모놀리식, Monorepo, 비용 0원, KST)을 비‑협상 조건으로 삼고, 데이터 모델(직원·사용내역·첨부·참석자·공동예산·구매신청), 잔액·이월·누적 한도·소멸·일할계산 로직(규정 3·4·5·7장을 단일 기준), 매월 1일 cron 자동 처리, 권한 분리를 중점 설계해 주세요. 계산 로직은 고위험 영역이므로 단위 테스트 전략을 함께 제시해 주세요.
