import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getAbsolutePath } from "@/lib/files";

// 보호된 사진 서빙 (Story 2.1).
// 정적 폴더 노출 금지(NFR4 유출 방지) — 세션·권한 검증 후 디스크에서 읽어 응답.
// 권한 정책(FR13):
//   - PERSONAL_SNACK : 본인(payerId === session.user.id) 또는 관리자(role === "ADMIN")
//   - TEAM_DINNER / COMMON_WELFARE : 회사 공동 예산 → 로그인한 전 직원 공유 조회 허용
//     (Story 3.2 AC5 — 회식비 목록 썸네일을 다른 직원도 봐야 함. 개인 간식비 가드는 보존.)
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return new NextResponse("권한이 없습니다.", {
        status: 401,
        headers: PRIVATE_HEADERS,
      });
    }

    const { id } = await context.params;
    const attachment = await prisma.attachment.findUnique({
      where: { id },
      include: { expense: { select: { payerId: true, category: true } } },
    });
    if (!attachment) {
      return new NextResponse("파일을 찾을 수 없습니다.", {
        status: 404,
        headers: PRIVATE_HEADERS,
      });
    }

    // 이론상 없음(expenseId·batchId·requestId 모두 null) — 방어적으로 404.
    if (
      attachment.batchId == null &&
      attachment.expense == null &&
      attachment.requestId == null
    ) {
      return new NextResponse("파일을 찾을 수 없습니다.", {
        status: 404,
        headers: PRIVATE_HEADERS,
      });
    }

    // Story 4.3: 물품 실물 사진(requestId 채워짐)은 개인 증빙 → 본인(신청자) 또는 관리자만.
    //   배치 영수증(batchId, 전 직원 조회)과 다른 분기. expense 첨부와도 독립.
    if (attachment.requestId != null) {
      const request = await prisma.purchaseRequest.findUnique({
        where: { id: attachment.requestId },
        select: { requesterId: true },
      });
      const isOwner = request?.requesterId === session.user.id;
      const isAdmin = session.user.role === "ADMIN";
      if (!isOwner && !isAdmin) {
        return new NextResponse("권한이 없습니다.", {
          status: 403,
          headers: PRIVATE_HEADERS,
        });
      }
    }

    // Story 4.2: 배치 영수증(batchId 채워짐)은 로그인한 전 직원이 조회 가능.
    //   본인 차감액이 실제 결제액과 맞는지 확인하는 용도(사용자 결정 2026-06-11).
    //   등록·수정은 관리자 일괄 결제 경로에만 있으므로 조회 허용은 안전.
    // expense 첨부(개인/회식/공용)는 기존 정책 유지:
    //   - 본인(payerId) 또는 관리자 또는 공유 카테고리(회식비·공용 복지비)만 허용.
    if (attachment.expense != null) {
      const isOwner = attachment.expense.payerId === session.user.id;
      const isAdmin = session.user.role === "ADMIN";
      const isSharedCategory =
        attachment.expense.category === "TEAM_DINNER" ||
        attachment.expense.category === "COMMON_WELFARE";
      if (!isOwner && !isAdmin && !isSharedCategory) {
        return new NextResponse("권한이 없습니다.", {
          status: 403,
          headers: PRIVATE_HEADERS,
        });
      }
    }

    // 경로 탈출은 저장 시점에 차단되지만, 방어적으로 한 번 더 확인.
    let absPath: string;
    try {
      absPath = getAbsolutePath(attachment.filePath);
    } catch {
      return new NextResponse("파일을 찾을 수 없습니다.", {
        status: 404,
        headers: PRIVATE_HEADERS,
      });
    }

    const buffer = await fs.readFile(absPath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        ...PRIVATE_HEADERS,
      },
    });
  } catch (error) {
    console.error("[api/files] 파일 응답 실패:", error);
    return new NextResponse("파일을 불러올 수 없습니다.", {
      status: 500,
      headers: PRIVATE_HEADERS,
    });
  }
}
