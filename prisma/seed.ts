// 초기 계정 시드.
// 로그인·권한 분리를 실제로 검증하려면 관리자/사원 계정이 필요하다.
// (직원 계정의 일반 등록·초기 비번 발급 UI는 Story 1.4에서 구현)
//
// 실행:  npx prisma db seed
// 이미 존재하면 건너뛴다(upsert). 운영 배포 시 초기 비밀번호는 즉시 변경할 것.

import { PrismaClient, type Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const INITIAL_PASSWORD = "decasight1234"; // 최초 로그인용 임시 비밀번호

// 시드 계정 목록. 이메일은 소문자로 저장(로그인 조회와 일관성 — 1.2 QA 권고).
// 운영에서는 관리자 1개만 시드한다. 직원 계정은 관리자 화면(직원 관리)에서 등록한다.
// (과거의 employee@decasight.com 등 테스트 계정은 제거 — 재시드로 되살아나지 않게)
const SEED_USERS: { email: string; name: string; role: Role }[] = [
  { email: "admin@decasight.com", name: "관리자", role: "ADMIN" },
];

async function main() {
  const hashedPassword = await bcrypt.hash(INITIAL_PASSWORD, 10);

  for (const u of SEED_USERS) {
    const email = u.email.trim().toLowerCase();
    const user = await prisma.user.upsert({
      where: { email },
      update: {}, // 이미 있으면 그대로 둔다(비번 덮어쓰지 않음)
      create: {
        email,
        name: u.name,
        hashedPassword,
        role: u.role,
        hireDate: new Date("2025-01-01"),
        mustChangePassword: true,
      },
    });
    console.log(`✅ 계정 준비 완료: ${user.email} (${user.role})`);
  }

  console.log(`   공통 초기 비밀번호: ${INITIAL_PASSWORD} (로그인 후 변경 권장)`);
}

main()
  .catch((e) => {
    console.error("시드 실행 실패:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
