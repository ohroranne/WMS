"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { requireUser, signOut } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { validateNewPassword } from "@/lib/domain/password";

export type ChangePasswordState = { ok: boolean; message?: string };

// 본인의 비밀번호를 새로 설정한다(최초 로그인 시 강제 변경 + 일반 변경 공용).
// 변경 성공 후에는 JWT 의 옛 mustChangePassword 플래그를 단순히 비우기 위해
// signOut → /login 으로 보낸다(설계 결정: 최초 1회 이벤트라 수용 가능).
export async function changeOwnPassword(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  // 1) 권한: 로그인 본인
  const sessionUser = await requireUser();

  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!newPassword || !confirmPassword) {
    return { ok: false, message: "새 비밀번호를 두 번 모두 입력하세요." };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, message: "두 번 입력한 비밀번호가 일치하지 않습니다." };
  }

  // 2) 서버 경계 재검증(클라이언트 검증만 신뢰 금지)
  const rule = validateNewPassword(newPassword);
  if (!rule.ok) {
    return { ok: false, message: rule.message ?? "비밀번호 규칙을 다시 확인하세요." };
  }

  // 3) bcrypt 해시 → 갱신 + mustChangePassword false
  const hashed = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: sessionUser.id },
    data: { hashedPassword: hashed, mustChangePassword: false },
  });

  // 4) 세션 정리: 옛 mustChangePassword=true 가 JWT 에 남아 있어 강제 흐름이
  //    한 번 더 발동되는 것을 피하기 위해 로그아웃 → 로그인 화면.
  await signOut({ redirect: false });
  redirect("/login?changed=1");
}
