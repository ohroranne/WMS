// Auth.js v5 의 로그인/로그아웃/세션 처리 엔드포인트.
// 실제 로직은 lib/auth.ts 에 있고, 여기서는 핸들러만 노출한다.
import { handlers } from "@/lib/auth";

export const { GET, POST } = handlers;
