# Unified Project Structure

```plaintext
welfare_tracker/
├── app/                         # Next.js App Router (화면 + 서버 로직)
│   ├── (auth)/                  # 로그인
│   ├── (employee)/              # 직원 화면 + actions.ts
│   ├── (admin)/                 # 관리자 화면 + actions.ts
│   └── api/                     # health, cron, files Route Handlers
├── components/                  # UI 컴포넌트 (ui/ = shadcn, 도메인 컴포넌트)
├── lib/
│   ├── domain/                  # 순수 계산 함수 (단위 테스트 대상)
│   ├── services/                # 트랜잭션·오케스트레이션
│   ├── db.ts auth.ts files.ts   # 인프라 유틸
│   └── types/                   # 공유 타입(Prisma 보완)
├── prisma/
│   ├── schema.prisma            # DB 스키마 단일 정의
│   ├── migrations/              # 마이그레이션 이력
│   └── seed.ts                  # 초기 관리자 계정 등 시드
├── tests/                       # Vitest (domain 단위·서비스 통합)
├── public/                      # 정적 자산(브랜드 로고 등)
├── docs/                        # prd.md, architecture.md, brief.md ...
│   └── assets/brand/            # 로고 원본
├── data/uploads/                # (Docker 볼륨 마운트) 영수증·물품 사진 — git 제외
├── docker-compose.yml           # 앱 + DB (+ cron) 정의
├── Dockerfile                   # Next.js 프로덕션 이미지
├── .env.example                 # 환경변수 템플릿
├── package.json
└── README.md                    # 비전공자용 실행·배포 절차
```
