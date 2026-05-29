"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { config } from "@/lib/config";
import { isAllowedCompanyEmail } from "@/lib/domain/email";

export type LoginState = { ok: boolean; message?: string };

// 로그인 서버 액션.
// 성공 시 signIn 이 /dashboard 로 리다이렉트(throw)하며, 실패 시 한국어 메시지를 돌려준다.
export async function login(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { ok: false, message: "이메일과 비밀번호를 모두 입력해주세요." };
  }

  // AC2: 회사 도메인이 아니면 명확히 구분된 안내를 준다.
  if (!isAllowedCompanyEmail(email, config.allowedEmailDomain)) {
    return {
      ok: false,
      message: `회사 이메일(@${config.allowedEmailDomain})로만 로그인할 수 있습니다.`,
    };
  }

  try {
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
  } catch (error) {
    // AC3: 미등록 계정·비밀번호 오류는 계정 존재를 노출하지 않도록 동일 메시지.
    if (error instanceof AuthError) {
      return { ok: false, message: "이메일 또는 비밀번호가 올바르지 않습니다." };
    }
    // 성공 시 발생하는 리다이렉트(NEXT_REDIRECT)는 그대로 전파해야 한다.
    throw error;
  }

  return { ok: true };
}
