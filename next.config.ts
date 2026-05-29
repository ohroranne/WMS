import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker용 경량 실행 이미지를 위해 standalone 출력을 켠다.
  // (.next/standalone 에 실행에 필요한 최소 파일만 모아준다)
  output: "standalone",
};

export default nextConfig;
