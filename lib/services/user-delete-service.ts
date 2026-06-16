// 계정 영구 삭제(cascade) 서비스 — 관리자 직원 관리 화면의 "삭제" 기능.
// 트랜잭션·오케스트레이션 레이어 — 잠금 판정 규칙은 lib/domain/employee-guard.ts(canDeleteUser)가 담당.
//
// 왜 서비스로 분리하나:
//   한 사용자를 지우려면 그 사용자를 참조하는 여러 테이블의 행을 FK(외래키) 의존 순서대로
//   먼저 지워야 한다. 순서가 틀리면 "참조 무결성 위반"으로 삭제가 실패한다. 이 순서·관계를
//   한 곳(트랜잭션)에 모아 부분 삭제(일부만 지워지고 멈춤)를 막는다.
//
// "경고 후 강제 삭제" 정책(사용자 결정): 잔액·구매·정산 기록이 있어도 계정과 함께 영구 삭제한다.
//   경고·확인은 UI(EmployeeListRow)와 가드가 담당하고, 여기서는 실제 삭제만 수행한다.
//
// 무결성 메모:
//   · 다른 사용자의 데이터는 보존한다.
//     - 이 사용자가 "참석자"로 들어간 다른 사람의 회식 명단 행은 지우지 않고 userId 만 null 로
//       바꾼다(이름 스냅샷은 증빙으로 남김 — 스키마 정의: userId null = 외부 참석자).
//     - 이 사용자가 "검토자"로 처리한 다른 사람의 수정요청은 지우지 않고 reviewedById 만 null 로.
//   · soft pointer(FK 없는 relatedExpenseId/batchId 등)는 건드리지 않는다(기존 관례 답습).
//   · 첨부 파일은 트랜잭션 커밋 후 디스크에서 best-effort 로 삭제한다(DB 와 분리).

import { promises as fs } from "node:fs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAbsolutePath } from "@/lib/files";

type Tx = Prisma.TransactionClient;

export type DeleteUserResult = {
  // 화면 안내·로그용 삭제 건수 요약.
  expenses: number;
  personalLedger: number;
  purchaseRequests: number;
  attachments: number;
  editRequests: number;
  attendees: number;
};

// 사용자 1명과 그에 종속된 모든 데이터를 한 트랜잭션에서 삭제한다.
// 반환: 삭제 건수 요약(디스크 파일 정리는 내부에서 커밋 후 수행).
export async function deleteUserCascade(userId: string): Promise<DeleteUserResult> {
  // 트랜잭션 안에서 모은, 커밋 후 디스크에서 지울 첨부 상대경로.
  let filePathsToUnlink: string[] = [];

  const result = await prisma.$transaction(async (tx: Tx) => {
    // 1) 이 사용자가 결제자(payer)인 사용 내역 id 목록.
    const ownExpenses = await tx.expense.findMany({
      where: { payerId: userId },
      select: { id: true },
    });
    const ownExpenseIds = ownExpenses.map((e) => e.id);

    // 2) 수정·삭제 요청 정리.
    //    - 이 사용자의 내역에 달린 요청, 또는 이 사용자가 올린 요청은 삭제.
    //    - 이 사용자가 "검토자"로 처리한 (남의) 요청은 보존하되 reviewedById 만 null 로.
    const editRequestsDeleted = await tx.editRequest.deleteMany({
      where: {
        OR: [
          { expenseId: { in: ownExpenseIds } },
          { requesterId: userId },
        ],
      },
    });
    await tx.editRequest.updateMany({
      where: { reviewedById: userId },
      data: { reviewedById: null },
    });

    // 3) 회식 참석자 명단 정리.
    //    - 이 사용자의 내역에 달린 참석자 행은 삭제(내역과 함께 사라짐).
    //    - 남의 회식에 참석자로 들어간 행은 보존하되 userId 만 null(이름 스냅샷 증빙 유지).
    const attendeesDeleted = await tx.expenseAttendee.deleteMany({
      where: { expenseId: { in: ownExpenseIds } },
    });
    await tx.expenseAttendee.updateMany({
      where: { userId },
      data: { userId: null },
    });

    // 4) 첨부 정리 — DB 행 삭제 + 디스크 경로 수집.
    //    (a) 이 사용자의 내역에 붙은 첨부, (b) 이 사용자의 구매 신청에 붙은 첨부.
    const requests = await tx.purchaseRequest.findMany({
      where: { requesterId: userId },
      select: { id: true },
    });
    const requestIds = requests.map((r) => r.id);

    const attachments = await tx.attachment.findMany({
      where: {
        OR: [
          { expenseId: { in: ownExpenseIds } },
          { requestId: { in: requestIds } },
        ],
      },
      select: { id: true, filePath: true },
    });
    filePathsToUnlink = attachments.map((a) => a.filePath);
    const attachmentsDeleted = await tx.attachment.deleteMany({
      where: { id: { in: attachments.map((a) => a.id) } },
    });

    // 5) 구매 신청 삭제(첨부 제거 후).
    const purchaseRequestsDeleted = await tx.purchaseRequest.deleteMany({
      where: { requesterId: userId },
    });

    // 6) 사용 내역 삭제(참석자·요청·첨부 제거 후).
    const expensesDeleted = await tx.expense.deleteMany({
      where: { payerId: userId },
    });

    // 7) 개인 잔액 거래내역 삭제.
    const ledgerDeleted = await tx.personalLedger.deleteMany({
      where: { userId },
    });

    // 8) 마지막으로 사용자 본인 삭제.
    await tx.user.delete({ where: { id: userId } });

    return {
      expenses: expensesDeleted.count,
      personalLedger: ledgerDeleted.count,
      purchaseRequests: purchaseRequestsDeleted.count,
      attachments: attachmentsDeleted.count,
      editRequests: editRequestsDeleted.count,
      attendees: attendeesDeleted.count,
    };
  });

  // 트랜잭션 커밋 성공 후에만 디스크 파일을 지운다(롤백되면 파일은 그대로 둬야 함).
  // 파일 삭제 실패는 치명적이지 않으므로 best-effort(이미 없거나 권한 문제여도 무시).
  for (const relPath of filePathsToUnlink) {
    try {
      await fs.unlink(getAbsolutePath(relPath));
    } catch {
      // 무시 — DB 정합성은 이미 보장됨. 고아 파일은 운영상 무해.
    }
  }

  return result;
}
