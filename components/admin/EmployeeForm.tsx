"use client";

import { useActionState, useRef, useState } from "react";
import {
  createEmployee,
  type CreateEmployeeState,
} from "@/app/(admin)/admin/employees/actions";

const initialState: CreateEmployeeState = { ok: false };

// 직원 등록 폼.
//  - 이름·회사 이메일·입사일·역할 입력
//  - 성공 시 평문 임시 비밀번호를 1회 표시(눈에 띄게) + 복사 버튼
//  - 화면 이동 시 사라짐(다시 보려면 재발급) — 설계상 의도
export function EmployeeForm() {
  const [state, formAction, pending] = useActionState(
    createEmployee,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [copied, setCopied] = useState(false);

  // 성공 직후 폼을 비워 다음 직원 등록을 바로 받을 수 있게.
  // 단, 결과(임시 비번)는 state로 남으므로 사라지지 않는다.
  if (state.ok && formRef.current) {
    formRef.current.reset();
  }

  async function copyTempPassword() {
    if (!state.tempPassword) return;
    try {
      await navigator.clipboard.writeText(state.tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 복사 권한 미부여 등 — 사용자가 수동 선택해도 되도록 조용히 무시
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form ref={formRef} action={formAction} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-medium text-gray-700">
            이름
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            placeholder="홍길동"
            className="rounded-lg border border-gray-300 px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium text-gray-700">
            회사 이메일
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            placeholder="name@decasight.com"
            className="rounded-lg border border-gray-300 px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="hireDate" className="text-sm font-medium text-gray-700">
            입사일
          </label>
          <input
            id="hireDate"
            name="hireDate"
            type="date"
            required
            className="rounded-lg border border-gray-300 px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="role" className="text-sm font-medium text-gray-700">
            역할
          </label>
          <select
            id="role"
            name="role"
            required
            defaultValue="EMPLOYEE"
            className="rounded-lg border border-gray-300 bg-white px-4 py-3 text-base outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-cyan"
          >
            <option value="EMPLOYEE">사원</option>
            <option value="ADMIN">관리자</option>
          </select>
        </div>

        {state.message && !state.ok ? (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {state.message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending}
          className="mt-2 rounded-lg bg-brand-navy px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "등록 중…" : "직원 등록"}
        </button>
      </form>

      {state.ok && state.tempPassword ? (
        <div
          role="status"
          className="rounded-lg border-2 border-brand-cyan bg-brand-cyan/10 p-4"
        >
          <p className="text-sm font-semibold text-brand-navy">
            {state.createdName}님 계정이 생성되었습니다.
          </p>
          <p className="mt-1 break-all text-xs text-gray-600">
            {state.createdEmail}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-700">임시 비밀번호:</span>
            <code className="select-all rounded bg-white px-3 py-1.5 font-mono text-base font-bold text-brand-navy ring-1 ring-brand-cyan">
              {state.tempPassword}
            </code>
            <button
              type="button"
              onClick={copyTempPassword}
              className="rounded-md border border-brand-navy px-3 py-1.5 text-sm font-medium text-brand-navy transition-colors hover:bg-brand-navy hover:text-white"
            >
              {copied ? "복사됨" : "복사"}
            </button>
          </div>
          <p className="mt-3 text-xs text-gray-500">
            이 비밀번호는 이 화면에서만 1회 표시됩니다. 직원에게 전달한 뒤 새로
            고치면 사라집니다(분실 시 재발급).
          </p>
        </div>
      ) : null}
    </div>
  );
}
