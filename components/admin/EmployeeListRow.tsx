"use client";

import { useState, useTransition } from "react";
import {
  resetPassword,
  updateEmployee,
  type ResetPasswordResult,
  type UpdateEmployeeState,
} from "@/app/(admin)/admin/employees/actions";

type Props = {
  id: string;
  name: string;
  email: string;
  role: "EMPLOYEE" | "ADMIN";
  hireDate: Date;
  status: "ACTIVE" | "INACTIVE";
  currentUserId: string;
};

// 입사일을 KST 기준 YYYY-MM-DD 로 변환한다.
// 표시·input[type=date] 초기값·서버 저장(`T00:00:00+09:00`) 가 같은 시간대를 쓰도록 통일 → 하루 어긋남 방지(NH-B).
function kstYmd(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// 직원 목록의 한 행.
//  - 표시 모드: 이름·역할 배지·이메일·입사일·재직 상태·"수정" / "비밀번호 재발급" 버튼.
//  - 편집 모드: 같은 행 안에서 이름·입사일·역할·재직 상태 4개 필드만 수정(이메일은 read-only).
//  - 본인 행: 역할/재직 상태 select 는 disabled + 헬프 텍스트(AC5).
export function EmployeeListRow({
  id,
  name,
  email,
  role,
  hireDate,
  status,
  currentUserId,
}: Props) {
  const isSelf = currentUserId === id;
  const hireYmd = kstYmd(hireDate);

  // 재발급 상태(1.4 기존)
  const [resetPending, startResetTransition] = useTransition();
  const [resetResult, setResetResult] = useState<ResetPasswordResult | null>(null);
  const [copied, setCopied] = useState(false);

  // 편집 상태(1.5 추가)
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(name);
  const [editHireDate, setEditHireDate] = useState(hireYmd);
  const [editRole, setEditRole] = useState<Props["role"]>(role);
  const [editStatus, setEditStatus] = useState<Props["status"]>(status);
  const [savePending, startSaveTransition] = useTransition();
  const [updateResult, setUpdateResult] = useState<UpdateEmployeeState | null>(null);

  function onReset() {
    const confirmed = window.confirm(
      `${name}님의 비밀번호를 재발급하시겠습니까?\n새 임시 비밀번호가 발급되며, 기존 비밀번호는 사용할 수 없습니다.`,
    );
    if (!confirmed) return;

    startResetTransition(async () => {
      const r = await resetPassword(id);
      setResetResult(r);
      setCopied(false);
    });
  }

  async function copyTempPassword() {
    if (!resetResult?.tempPassword) return;
    try {
      await navigator.clipboard.writeText(resetResult.tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 무시
    }
  }

  function startEdit() {
    setEditName(name);
    setEditHireDate(hireYmd);
    setEditRole(role);
    setEditStatus(status);
    setUpdateResult(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setUpdateResult(null);
  }

  function onSave() {
    startSaveTransition(async () => {
      const r = await updateEmployee({
        userId: id,
        name: editName,
        hireDate: editHireDate,
        role: editRole,
        status: editStatus,
      });
      setUpdateResult(r);
      // 성공 시 편집 모드 종료 — revalidatePath 로 서버에서 새 값이 반영된다.
      if (r?.ok) setEditing(false);
    });
  }

  return (
    <li className="flex flex-col gap-2 border-b border-gray-200 py-3 last:border-b-0">
      {!editing ? (
        // ─── 표시 모드 ──────────────────────────────────────────
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col">
            <span className="text-base font-medium text-brand-navy">
              {name}
              <span className="ml-2 rounded-full bg-brand-cyan/20 px-2 py-0.5 text-xs font-semibold text-brand-navy">
                {role === "ADMIN" ? "관리자" : "사원"}
              </span>
              <span
                className={
                  status === "ACTIVE"
                    ? "ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700"
                    : "ml-2 rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-600"
                }
              >
                {status === "ACTIVE" ? "재직" : "퇴사"}
              </span>
            </span>
            <span className="break-all text-sm text-gray-500">{email}</span>
            <span className="text-xs text-gray-500">입사일 {hireYmd}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={startEdit}
              className="rounded-md border border-brand-navy px-3 py-1.5 text-sm font-medium text-brand-navy transition-colors hover:bg-brand-navy hover:text-white"
            >
              수정
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={resetPending}
              className="rounded-md border border-brand-navy px-3 py-1.5 text-sm font-medium text-brand-navy transition-colors hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resetPending ? "재발급 중…" : "비밀번호 재발급"}
            </button>
          </div>
        </div>
      ) : (
        // ─── 편집 모드 ──────────────────────────────────────────
        <div className="rounded-lg border border-brand-cyan/40 bg-brand-cyan/5 p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col text-sm">
              <span className="mb-1 font-medium text-brand-navy">이름</span>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={savePending}
                maxLength={50}
                className="rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-navy focus:outline-none disabled:bg-gray-100"
              />
            </label>
            <label className="flex flex-col text-sm">
              <span className="mb-1 font-medium text-brand-navy">입사일</span>
              <input
                type="date"
                value={editHireDate}
                onChange={(e) => setEditHireDate(e.target.value)}
                disabled={savePending}
                className="rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-navy focus:outline-none disabled:bg-gray-100"
              />
            </label>
            <label className="flex flex-col text-sm">
              <span className="mb-1 font-medium text-brand-navy">역할</span>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as Props["role"])}
                disabled={savePending || isSelf}
                className="rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-navy focus:outline-none disabled:bg-gray-100 disabled:text-gray-500"
              >
                <option value="EMPLOYEE">사원</option>
                <option value="ADMIN">관리자</option>
              </select>
            </label>
            <label className="flex flex-col text-sm">
              <span className="mb-1 font-medium text-brand-navy">재직 상태</span>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as Props["status"])}
                disabled={savePending || isSelf}
                className="rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-navy focus:outline-none disabled:bg-gray-100 disabled:text-gray-500"
              >
                <option value="ACTIVE">재직(ACTIVE)</option>
                <option value="INACTIVE">퇴사(INACTIVE)</option>
              </select>
            </label>
          </div>

          {isSelf ? (
            <p className="mt-2 text-xs text-gray-500">
              본인의 역할·상태는 변경할 수 없습니다.
            </p>
          ) : null}

          <div className="mt-3 flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-500">이메일</span>
            <span className="break-all rounded-md bg-gray-100 px-2 py-1.5 text-sm text-gray-600">
              {email}
            </span>
            <span className="text-xs text-gray-500">
              이메일은 변경할 수 없습니다. 필요 시 새 계정을 발급하세요.
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={savePending}
              className="rounded-md bg-brand-navy px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savePending ? "저장 중…" : "저장"}
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={savePending}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* 수정 결과 토스트(성공/실패) — 옵셔널 체이닝(dev 모드 함정 가드) */}
      {updateResult && !updateResult?.ok && updateResult?.message ? (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {updateResult.message}
        </p>
      ) : null}
      {updateResult && updateResult?.ok && updateResult?.message ? (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
        >
          {updateResult.message}
        </p>
      ) : null}

      {/* 재발급 결과(1.4 기존 동작 보존) */}
      {resetResult && resetResult.ok && resetResult.tempPassword ? (
        <div
          role="status"
          className="rounded-lg border-2 border-brand-cyan bg-brand-cyan/10 p-3"
        >
          <p className="text-sm font-semibold text-brand-navy">
            {resetResult.resetName}님의 새 임시 비밀번호가 발급되었습니다.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="select-all rounded bg-white px-3 py-1.5 font-mono text-base font-bold text-brand-navy ring-1 ring-brand-cyan">
              {resetResult.tempPassword}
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

      {resetResult && !resetResult.ok && resetResult.message ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {resetResult.message}
        </p>
      ) : null}
    </li>
  );
}
