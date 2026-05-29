import { describe, it, expect } from "vitest";
import { config } from "@/lib/config";

// 스모크 테스트: 테스트 도구(Vitest)와 "@/" 경로 별칭이 정상 동작하는지만 확인.
// (잔액·이월 등 실제 계산 단위 테스트는 이후 스토리에서 추가된다.)
describe("스모크 테스트", () => {
  it("기본 산술이 동작한다", () => {
    expect(1 + 1).toBe(2);
  });

  it('"@/" 경로 별칭으로 config 모듈을 불러온다', () => {
    expect(config).toBeDefined();
    expect(typeof config.tz).toBe("string");
    expect(typeof config.allowedEmailDomain).toBe("string");
  });
});
