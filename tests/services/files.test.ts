import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";

// lib/config 의 uploadDir 을 매 호출마다 process.env.UPLOAD_DIR 에서 재평가하도록 lazy getter 로 모킹.
// (실제 모듈은 모듈 로드 시점에 한 번만 평가하므로, beforeEach 에서 env 를 바꿔도 반영되지 않는다.)
vi.mock("@/lib/config", () => ({
  config: {
    get uploadDir() {
      return process.env.UPLOAD_DIR ?? "./data/uploads";
    },
  },
}));

import { saveImage, getAbsolutePath } from "@/lib/files";

let tmpDir: string;
let originalUploadDir: string | undefined;

beforeEach(async () => {
  originalUploadDir = process.env.UPLOAD_DIR;
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "welfare-files-"));
  process.env.UPLOAD_DIR = tmpDir;
});

afterEach(async () => {
  if (originalUploadDir === undefined) delete process.env.UPLOAD_DIR;
  else process.env.UPLOAD_DIR = originalUploadDir;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function makeFile(opts: { name: string; type: string; size: number }): File {
  const data = new Uint8Array(opts.size);
  return new File([data], opts.name, { type: opts.type });
}

describe("saveImage — 정상 저장", () => {
  it("허용 MIME(jpeg) + 정상 크기 → <yearMonth>/<uuid>.jpg 패턴으로 저장", async () => {
    const file = makeFile({ name: "receipt.jpg", type: "image/jpeg", size: 1024 });
    const stored = await saveImage(file, { yearMonth: "2026-06" });

    expect(stored.filePath).toMatch(/^2026-06\/[0-9a-f-]{36}\.jpg$/);
    expect(stored.mimeType).toBe("image/jpeg");
    expect(stored.sizeBytes).toBe(1024);
    expect(stored.originalName).toBe("receipt.jpg");

    // 디스크에 실제 파일이 있는지 확인
    const absPath = path.join(tmpDir, stored.filePath);
    const stat = await fs.stat(absPath);
    expect(stat.size).toBe(1024);
  });
});

describe("saveImage — MIME 거부", () => {
  it("application/pdf 등 허용 외 MIME 은 한국어 메시지로 throw", async () => {
    const file = makeFile({ name: "doc.pdf", type: "application/pdf", size: 1024 });
    await expect(saveImage(file, { yearMonth: "2026-06" })).rejects.toThrow(
      "지원하지 않는 이미지 형식입니다.",
    );
  });
});

describe("saveImage — 용량 거부", () => {
  it("11MB 파일은 한국어 메시지로 throw", async () => {
    const file = makeFile({
      name: "big.jpg",
      type: "image/jpeg",
      size: 11 * 1024 * 1024,
    });
    await expect(saveImage(file, { yearMonth: "2026-06" })).rejects.toThrow(
      "사진 용량은 10MB 이하만 업로드할 수 있습니다.",
    );
  });
});

describe("getAbsolutePath — 경로 탈출 차단", () => {
  it("../ 로 시작하는 상대경로는 invalid path 로 throw", () => {
    expect(() => getAbsolutePath("../etc/passwd")).toThrow("invalid path");
  });

  it("절대경로처럼 보이는 입력도 차단", () => {
    expect(() => getAbsolutePath("/etc/passwd")).toThrow("invalid path");
  });
});
