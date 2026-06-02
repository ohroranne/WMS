// 영수증·물품 사진 디스크 저장 유틸 (Story 2.1).
// 외부 정적 노출 금지 — 모든 사진은 UPLOAD_DIR(Docker 볼륨) 에 저장하고
// /api/files/[id] 라우트에서 세션·권한 검증 후에만 스트리밍한다. (NFR4)

import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";

// 허용 MIME — 모바일(아이폰 HEIC/HEIF 포함)·갤러리(JPG/PNG/WebP) 모두 지원.
export const ALLOWED_IMAGE_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

// 용량 상한 — 사내 디스크·8명 규모·모바일 업로드 대역폭 보호. 본 스토리 결정값.
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

// .jfif 는 JPEG 의 별칭 확장자 (팀즈·카톡 등이 다운로드 시 사용).
const ALLOWED_EXT = new Set([
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "webp",
  "heic",
  "heif",
]);

export type StoredFile = {
  filePath: string; // UPLOAD_DIR 기준 상대경로 ("YYYY-MM/<uuid>.<ext>")
  originalName: string;
  mimeType: string;
  sizeBytes: number;
};

export async function saveImage(
  file: File,
  opts: { yearMonth: string },
): Promise<StoredFile> {
  const mimeType = file.type;
  if (!ALLOWED_IMAGE_MIME.includes(mimeType as (typeof ALLOWED_IMAGE_MIME)[number])) {
    throw new Error("지원하지 않는 이미지 형식입니다.");
  }

  // 확장자 화이트리스트 — 파일명이 .pdf 인데 MIME 만 image/* 로 위장하는 케이스 차단.
  const originalName = file.name ?? "upload";
  const rawExt = path.extname(originalName).replace(/^\./, "").toLowerCase();
  if (rawExt && !ALLOWED_EXT.has(rawExt)) {
    throw new Error("지원하지 않는 이미지 형식입니다.");
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("사진 용량은 10MB 이하만 업로드할 수 있습니다.");
  }

  // 디스크 파일명은 사용자 입력을 신뢰하지 않고 서버가 강제 생성한다.
  // ext 는 MIME → 확장자 매핑 결과만 사용(originalName 의 ../ 등 경로 조작 무력화).
  const ext = MIME_TO_EXT[mimeType];
  const relative = `${opts.yearMonth}/${randomUUID()}.${ext}`;
  const absPath = getAbsolutePath(relative);
  await fs.mkdir(path.dirname(absPath), { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(absPath, buffer);

  return {
    filePath: relative,
    originalName,
    mimeType,
    sizeBytes: file.size,
  };
}

// 경로 탈출 차단 — `path.resolve` 결과가 UPLOAD_DIR 의 하위가 아니면 throw.
export function getAbsolutePath(relative: string): string {
  const base = path.resolve(config.uploadDir);
  const resolved = path.resolve(base, relative);
  const rel = path.relative(base, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("invalid path");
  }
  return resolved;
}
