# ─────────────────────────────────────────────────────────────
# Next.js 프로덕션 이미지 (멀티스테이지 빌드)
#  1) deps    : 의존성 설치 + Prisma Client 생성
#  2) builder : next build (standalone 출력)
#  3) runner  : 실행에 필요한 최소 파일만 담은 경량 이미지
# 베이스: Node.js 20 (설계 기준)
# ─────────────────────────────────────────────────────────────

# 1) 의존성 설치 단계
FROM node:20-alpine AS deps
WORKDIR /app
# Prisma 엔진이 alpine(musl)에서 동작하려면 openssl 필요
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY prisma ./prisma
# npm ci 대신 npm install: 호스트(npm 11)와 컨테이너(npm 10)의 잠금파일 해석 차이 및
# 플랫폼별 선택적 의존성(linux-musl) 차이로 npm ci가 거부되는 것을 피한다.
RUN npm install --include=dev --no-audit --no-fund
# 컨테이너(리눅스) 환경에 맞는 Prisma Client 생성
RUN npx prisma generate

# 2) 빌드 단계
FROM node:20-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# 3) 실행 단계
FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache openssl
ENV NODE_ENV=production
ENV PORT=3100
ENV HOSTNAME=0.0.0.0

# 비루트 사용자로 실행 (보안)
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# standalone 실행에 필요한 산출물만 복사
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# Prisma: 스키마 + 생성된 Client/엔진 (마이그레이션·DB 접근용)
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

# 업로드 폴더 (compose 볼륨이 여기 마운트됨)
RUN mkdir -p /app/data/uploads && chown -R nextjs:nodejs /app/data

USER nextjs
EXPOSE 3100

# standalone 서버 실행 (PORT/HOSTNAME 환경변수를 따른다)
CMD ["node", "server.js"]
