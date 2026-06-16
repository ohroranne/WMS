import type { Role, UserStatus } from "@prisma/client";

// 직원 정보 수정 시 두 가지 잠금 방지 가드 (순수 함수, DB 미의존).
//  - canChangeOwnSensitiveField: 본인의 역할/재직 상태 변경 시도 차단(AC5 본인 보호)
//  - canDeactivateOrDemote: 마지막 ACTIVE 관리자를 비활성화/강등 시도 차단(AC5 시스템 잠금 방지)
//
// 두 함수 모두 DB 를 모르는 순수 함수다. DB 카운트(본인 외 ACTIVE 관리자 수)는
// 호출 측(서버 액션)에서 조회해서 인자로 넘긴다 → 테스트가 단순해진다.

export type GuardResult = { ok: true } | { ok: false; message: string };

// AC5 — 본인 보호.
// 본인의 역할/재직 상태를 직접 변경하려는 시도는 차단한다.
// (이름·입사일은 호출 자체를 안 한다 — 본인이 본인의 이름·입사일을 바꾸는 것은 허용.)
export function canChangeOwnSensitiveField(
  actorId: string,
  targetId: string,
  field: "role" | "status",
): GuardResult {
  if (actorId !== targetId) return { ok: true };
  // 받침에 맞춘 조사("역할은" / "재직 상태는") — 단순 템플릿 치환은 "역할는" 같은 비문이 나온다.
  const message =
    field === "role"
      ? "본인의 역할은 변경할 수 없습니다. 다른 관리자에게 요청하세요."
      : "본인의 재직 상태는 변경할 수 없습니다. 다른 관리자에게 요청하세요.";
  return { ok: false, message };
}

// 계정 영구 삭제 가드 (관리자 직원 관리 화면).
// 삭제는 되돌릴 수 없으므로 두 가지 잠금 위험만 순수 함수로 차단한다.
//  1) 본인 계정 삭제 차단 — 로그인한 관리자가 자기 계정을 지워 스스로 잠기는 것 방지.
//  2) 마지막 활성 관리자 삭제 차단 — 관리자가 ACTIVE 상태로 한 명도 안 남으면 시스템이
//     영원히 잠긴다(아무도 직원·정산을 관리 못 함). 대상이 ADMIN 인데 본인 외 ACTIVE
//     관리자가 0명이면 차단. (대상이 EMPLOYEE 면 잠금과 무관 → 무제한 통과.)
// 데이터(잔액·정산 기록) 보유 여부는 여기서 보지 않는다 — "경고 후 강제 삭제" 정책상
// 데이터가 있어도 삭제는 허용하되, 경고·확인은 UI(EmployeeListRow)가 담당한다.
export function canDeleteUser(args: {
  actorId: string;
  targetUserId: string;
  targetRole: Role;
  otherActiveAdminCount: number;
}): GuardResult {
  const { actorId, targetUserId, targetRole, otherActiveAdminCount } = args;

  // 1) 본인 계정 삭제 금지.
  if (actorId === targetUserId) {
    return {
      ok: false,
      message: "본인 계정은 삭제할 수 없습니다. 다른 관리자에게 요청하세요.",
    };
  }

  // 2) 마지막 활성 관리자 삭제 금지(대상이 ADMIN 일 때만 검사).
  if (targetRole === "ADMIN" && otherActiveAdminCount === 0) {
    return {
      ok: false,
      message:
        "마지막 활성 관리자는 삭제할 수 없습니다. 다른 관리자가 한 명 이상 ACTIVE 상태일 때만 삭제할 수 있습니다.",
    };
  }

  return { ok: true };
}

// AC5 — 마지막 ACTIVE 관리자 보호.
// 대상이 현재 ADMIN + ACTIVE 인데, 변경 결과가 그 상태를 깨뜨리는 경우
// (= 역할이 EMPLOYEE 로 강등되거나 상태가 INACTIVE 가 되는 경우)에만 검사한다.
// 본인 외 ACTIVE 관리자가 0 명이면 차단한다 — 시스템이 영원히 잠기는 것을 막는다.
//
// 이름·입사일만 바꾸는 호출이면 이 함수를 부르지 않는다(호출 측 책임).
export function canDeactivateOrDemote(args: {
  targetUserId: string;
  targetCurrentRole: Role;
  targetCurrentStatus: UserStatus;
  change: { role: Role; status: UserStatus };
  otherActiveAdminCount: number;
}): GuardResult {
  const { targetCurrentRole, targetCurrentStatus, change, otherActiveAdminCount } = args;

  // 대상이 현재 ADMIN+ACTIVE 가 아니라면 "마지막 관리자" 가 될 수 없으므로 통과.
  if (!(targetCurrentRole === "ADMIN" && targetCurrentStatus === "ACTIVE")) {
    return { ok: true };
  }

  // 변경 결과가 여전히 ADMIN+ACTIVE 이면 잠금 위험 없음(이름/입사일만 바뀐 케이스 등).
  const willStayAdminActive = change.role === "ADMIN" && change.status === "ACTIVE";
  if (willStayAdminActive) return { ok: true };

  // 여기까지 왔으면 변경 결과가 ADMIN+ACTIVE 를 깨뜨린다(EMPLOYEE 로 강등되거나 INACTIVE 가 됨).
  // 본인 외에 다른 ACTIVE 관리자가 있다면 안전 → 통과.
  if (otherActiveAdminCount > 0) return { ok: true };

  // 본인 외 ACTIVE 관리자 0 명 + 본인을 EMPLOYEE/INACTIVE 로 바꿈 = 시스템 잠금 → 차단.
  return {
    ok: false,
    message:
      "마지막 활성 관리자입니다. 다른 관리자가 한 명 이상 ACTIVE 상태일 때만 역할/재직 상태를 변경할 수 있습니다.",
  };
}
