# Deployment Architecture

## Deployment Strategy

**Frontend + Backend (단일 앱):**
- **Platform:** 사내 Docker 리눅스 서버
- **Build:** `next build` (Docker 멀티스테이지 빌드로 이미지 생성)
- **배포 방식:** `docker compose up -d --build` (앱 + DB 컨테이너)
- 영수증 디스크는 호스트 경로를 컨테이너에 볼륨 마운트(데이터 영속)

## CI/CD Pipeline

초기에는 **수동 배포 스크립트**로 충분하다(사내 단일 서버). git을 쓰면 추후 GitHub Actions로 자동화 가능.
```yaml
# (선택) 개념 예시 — 초기에는 서버에서 아래를 수동 실행해도 됨
# scripts/deploy.sh
#   git pull
#   docker compose build app
#   docker compose run --rm app npx prisma migrate deploy
#   docker compose up -d
```

## Environments

| Environment | URL | Backend URL | Purpose |
| --- | --- | --- | --- |
| Development | http://localhost:3100 | (동일 앱) | 로컬 개발 |
| Production | http://<사내서버 사설IP>:3100 | (동일 앱) | 사내 운영(VPN 외부접속) |

> 8명 규모이므로 별도 Staging 환경은 두지 않는다(필요 시 로컬로 검증). 단순함 우선.
> **포트 3100 고정:** 로컬에서 3000 포트를 다른 개발도구가 상시 점유하므로, 앱은 3000을 피해 **3100**으로 고정한다(`next dev/start -p 3100`, compose `3100:3100`). Story 1.1에서 확정.

## Backup and Recovery (백업·복구)

영수증 증빙은 「국세기본법」상 **5년 보관 의무**(NFR4)가 있고 데이터 유실 시 정산 신뢰가 무너지므로, 백업은 선택이 아니라 필수다. 구체 운영(주기·보관 위치)은 **수석님과 합의**해 확정한다.

- **데이터베이스:** 매일 1회 `pg_dump`로 덤프 → 앱 디스크와 **다른 위치/디스크**에 보관, 최근 N개 회전 보관. 예) `docker compose exec db pg_dump -U <user> welfare > backup/welfare_$(date +%F).sql`
- **첨부 파일(uploads 볼륨):** 사진이 저장된 호스트 디렉터리를 정기 복사(rsync/tar). DB 백업과 **동일 시점**으로 맞춰 정합성 유지.
- **보관:** 사내 정책에 따라 외부 유출 없이 사내 별도 저장소/디스크에 보관(클라우드 미사용). 5년 이상 보존.
- **복구 절차:** ① 컨테이너 정지 → ② DB 덤프 복원(`psql < backup.sql`) → ③ uploads 디렉터리 복원 → ④ `prisma migrate deploy`로 스키마 정합 확인 → ⑤ `/api/health` 확인. 절차는 README에 비전공자도 따라 할 수 있게 기록한다.
- **복구 리허설:** 분기 1회 백업본으로 복구가 실제로 되는지 점검(백업이 "존재"하는 것과 "복구되는" 것은 다름).

## Rollback (배포 롤백)

- **앱 롤백:** Docker 이미지에 버전 태그를 부여하고, 문제가 생기면 **직전 정상 태그로 재기동**(`docker compose up -d`에서 이미지 태그 교체). `latest` 단독 사용 금지.
- **DB 마이그레이션:** Prisma 마이그레이션은 **앞으로(deploy)만** 적용하며, 되돌리기는 위험하므로 배포 전 반드시 백업을 선행한다. 컬럼 삭제 등 파괴적 변경은 데이터 보존을 우선해 신중히 검토.
