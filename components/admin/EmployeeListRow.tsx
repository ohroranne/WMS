"use client";

import { useState, useTransition } from "react";
import {
  resetPassword,
  type ResetPasswordResult,
} from "@/app/(admin)/admin/employees/actions";

type Props = {
  id: string;
  name: string;
  email: string;
  role: "EMPLOYEE" | "ADMIN";
};

// 직원 목록의 한 행 + "비밀번호 재발급" 버튼.
// 재발급 직후 행 바로 아래에 임시 비밀번호를 1회 표시(복사 버튼 포함).
export function EmployeeListRow({ id, name, email, role }: Props) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ResetPasswordResult | null>(null);
  const [copied, setCopied] = useState(false);

  function onReset() {
    const confirmed = window.confirm(
      `${name}님의 비밀번호를 재발급하시겠습니까?\n새 임시 비밀번호가 발급되며, 기존 비밀번호는 사용할 수 없습니다.`,
    );
    if (!confirmed) return;

    startTransition(async () => {
      const r = await resetPassword(id);
      setResult(r);
      setCopied(false);
    });
  }

  async function copyTempPassword() {
    if (!result?.tempPassword) return;
    try {
      await navigator.clipboard.writeText(result.tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 무시
    }
  }

  return (
    <li className="flex flex-col gap-2 border-b border-gray-200 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-base font-medium text-brand-navy">
            {name}
            <span className="ml-2 rounded-full bg-brand-cyan/20 px-2 py-0.5 text-xs font-semibold text-brand-navy">
              {role === "ADMIN" ? "관리자" : "사원"}
            </span>
          </span>
          <span className="break-all text-sm text-gray-500">{email}</span>
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={pending}
          className="rounded-md border border-brand-navy px-3 py-1.5 text-sm font-medium text-brand-navy transition-colors hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "재발급 중…" : "비밀번호 재발급"}
        </button>
      </div>

      {result && result.ok && result.tempPassword ? (
        <div
          role="status"
          className="rounded-lg border-2 border-brand-cyan bg-brand-cyan/10 p-3"
        >
          <p className="text-sm font-semibold text-brand-navy">
            {result.resetName}님의 새 임시 비밀번호가 발급되었습니다.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="select-all rounded bg-white px-3 py-1.5 font-mono text-base font-bold text-brand-navy ring-1 ring-brand-cyan">
              {result.tempPassword}
            </code>
            <button
              type="button"
              onClick={copyTempPassword}
              className="rounded-md border border-brand-navy px-3 py-1.5 text-sm font-medium text-brand-navy transition-colors hover:bg-brand-navy hover:text-white"
            >
              {copied ? "복사됨" : "복사"}
            </button>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            이 비밀번호는 이 화면에서만 1회 표시됩니다. 다시 보려면 재발급해야
            합니다.
          </p>
        </div>
      ) : null}

      {result && !result.ok && result.message ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {result.message}
        </p>
      ) : null}
    </li>
  );
}
