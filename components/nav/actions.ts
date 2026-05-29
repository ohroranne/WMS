"use server";

import { signOut } from "@/lib/auth";

// 로그아웃: 세션을 지우고 로그인 화면으로 보낸다. (공통 헤더에서 사용)
export async function logout() {
  await signOut({ redirectTo: "/login" });
}
