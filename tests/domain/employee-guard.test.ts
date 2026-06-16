import { describe, it, expect } from "vitest";
import {
  canChangeOwnSensitiveField,
  canDeactivateOrDemote,
  canDeleteUser,
} from "@/lib/domain/employee-guard";

describe("canChangeOwnSensitiveField — 본인 보호 (AC5)", () => {
  const ME = "u-admin-1";
  const OTHER = "u-other";

  it("본인의 role 변경 시도는 차단된다(한국어 메시지)", () => {
    const r = canChangeOwnSensitiveField(ME, ME, "role");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain("본인의 역할");
      expect(r.message).toContain("다른 관리자에게 요청");
    }
  });

  it("본인의 status 변경 시도는 차단된다", () => {
    const r = canChangeOwnSensitiveField(ME, ME, "status");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("본인의 재직 상태");
  });

  it("타인의 role 변경은 통과한다", () => {
    expect(canChangeOwnSensitiveField(ME, OTHER, "role")).toEqual({ ok: true });
  });

  it("타인의 status 변경은 통과한다", () => {
    expect(canChangeOwnSensitiveField(ME, OTHER, "status")).toEqual({ ok: true });
  });
});

describe("canDeactivateOrDemote — 마지막 ACTIVE 관리자 보호 (AC5)", () => {
  const targetUserId = "u-target";

  it("마지막 ACTIVE 관리자를 INACTIVE 로 변경 시도(본인 외 ACTIVE 관리자 0명) → 차단", () => {
    const r = canDeactivateOrDemote({
      targetUserId,
      targetCurrentRole: "ADMIN",
      targetCurrentStatus: "ACTIVE",
      change: { role: "ADMIN", status: "INACTIVE" },
      otherActiveAdminCount: 0,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("마지막 활성 관리자");
  });

  it("마지막 ACTIVE 관리자를 EMPLOYEE 로 강등 시도(본인 외 ACTIVE 관리자 0명) → 차단", () => {
    const r = canDeactivateOrDemote({
      targetUserId,
      targetCurrentRole: "ADMIN",
      targetCurrentStatus: "ACTIVE",
      change: { role: "EMPLOYEE", status: "ACTIVE" },
      otherActiveAdminCount: 0,
    });
    expect(r.ok).toBe(false);
  });

  it("본인 외 ACTIVE 관리자 ≥ 1명이면 같은 변경(강등)도 통과한다", () => {
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "ADMIN",
        targetCurrentStatus: "ACTIVE",
        change: { role: "EMPLOYEE", status: "ACTIVE" },
        otherActiveAdminCount: 1,
      }),
    ).toEqual({ ok: true });
  });

  it("본인 외 ACTIVE 관리자 ≥ 1명이면 INACTIVE 전환도 통과한다", () => {
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "ADMIN",
        targetCurrentStatus: "ACTIVE",
        change: { role: "ADMIN", status: "INACTIVE" },
        otherActiveAdminCount: 2,
      }),
    ).toEqual({ ok: true });
  });

  it("대상이 EMPLOYEE 면 status 변경(ACTIVE→INACTIVE)은 무제한 통과", () => {
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "EMPLOYEE",
        targetCurrentStatus: "ACTIVE",
        change: { role: "EMPLOYEE", status: "INACTIVE" },
        otherActiveAdminCount: 0, // 관리자가 한 명도 없어도 EMPLOYEE 는 무관
      }),
    ).toEqual({ ok: true });
  });

  it("대상이 EMPLOYEE 면 status 변경(INACTIVE→ACTIVE)도 무제한 통과", () => {
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "EMPLOYEE",
        targetCurrentStatus: "INACTIVE",
        change: { role: "EMPLOYEE", status: "ACTIVE" },
        otherActiveAdminCount: 0,
      }),
    ).toEqual({ ok: true });
  });

  it("대상이 현재 ADMIN+INACTIVE 면(이미 비활성) 마지막 관리자 규칙은 적용 안 됨", () => {
    // 비활성 관리자를 ACTIVE 로 복구하는 케이스 등 — 잠금 위험과 무관.
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "ADMIN",
        targetCurrentStatus: "INACTIVE",
        change: { role: "ADMIN", status: "ACTIVE" },
        otherActiveAdminCount: 0,
      }),
    ).toEqual({ ok: true });
  });

  it("ADMIN+ACTIVE 가 그대로 유지되면(이름/입사일만 바뀜 — 호출 자체가 드묾) 통과", () => {
    expect(
      canDeactivateOrDemote({
        targetUserId,
        targetCurrentRole: "ADMIN",
        targetCurrentStatus: "ACTIVE",
        change: { role: "ADMIN", status: "ACTIVE" },
        otherActiveAdminCount: 0,
      }),
    ).toEqual({ ok: true });
  });
});

describe("canDeleteUser — 계정 영구 삭제 가드", () => {
  const ME = "u-admin-1";
  const OTHER = "u-other";

  it("본인 계정 삭제 시도는 차단된다(한국어 메시지)", () => {
    const r = canDeleteUser({
      actorId: ME,
      targetUserId: ME,
      targetRole: "ADMIN",
      otherActiveAdminCount: 5,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("본인 계정은 삭제할 수 없습니다");
  });

  it("마지막 활성 관리자(본인 외 ACTIVE 관리자 0명) 삭제는 차단된다", () => {
    const r = canDeleteUser({
      actorId: ME,
      targetUserId: OTHER,
      targetRole: "ADMIN",
      otherActiveAdminCount: 0,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("마지막 활성 관리자");
  });

  it("본인 외 ACTIVE 관리자가 있으면 다른 관리자 삭제는 통과", () => {
    expect(
      canDeleteUser({
        actorId: ME,
        targetUserId: OTHER,
        targetRole: "ADMIN",
        otherActiveAdminCount: 1,
      }),
    ).toEqual({ ok: true });
  });

  it("대상이 EMPLOYEE 면 관리자 수와 무관하게 삭제 통과", () => {
    expect(
      canDeleteUser({
        actorId: ME,
        targetUserId: OTHER,
        targetRole: "EMPLOYEE",
        otherActiveAdminCount: 0,
      }),
    ).toEqual({ ok: true });
  });
});
