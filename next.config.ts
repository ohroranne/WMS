import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker용 경량 실행 이미지를 위해 standalone 출력을 켠다.
  // (.next/standalone 에 실행에 필요한 최소 파일만 모아준다)
  output: "standalone",
  experimental: {
    // Story 2.1: 영수증 사진 업로드(최대 10MB)가 Server Action body 로 전송되므로
    // 기본 1MB 제한을 풀어준다. (saveImage / 폼 클라 검증과 같은 10MB 기준)
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
