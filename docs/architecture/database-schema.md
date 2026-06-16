# Database Schema

Prisma 스키마(`prisma/schema.prisma`)로 정의하며 Prisma Migrate로 관리한다. 핵심만 발췌(전체는 구현 시 확정).

```prisma
// datasource: PostgreSQL, generator: prisma-client-js
enum Role { EMPLOYEE ADMIN }
enum UserStatus { ACTIVE INACTIVE }
enum Category { PERSONAL_SNACK TEAM_DINNER COMMON_WELFARE }
enum ExpenseStatus { ACTIVE REFUNDED VOID }
enum LedgerType { GRANT CARRYOVER EXPIRE SPEND REFUND RESERVE RESERVE_RELEASE INITIAL_PRORATE }
enum BudgetLedgerType { GRANT CARRYOVER EXPIRE SPEND REFUND }
enum AttachmentType { RECEIPT PRODUCT }
enum RequestType { EDIT DELETE }
enum ReviewStatus { PENDING APPROVED REJECTED }
enum PurchaseStatus { REQUESTED BATCHED PURCHASED RECEIVED CANCELLED RETURNED }
enum CloseStatus { OPEN CLOSED }
enum JobType { MONTHLY_ROLLOVER PURCHASE_BATCH }
enum JobStatus { RUNNING SUCCESS FAILED }

model User {
  id                 String   @id @default(cuid())
  email              String   @unique
  name               String
  hashedPassword     String
  role               Role     @default(EMPLOYEE)
  hireDate           DateTime
  status             UserStatus @default(ACTIVE)
  mustChangePassword Boolean  @default(true)
  createdAt          DateTime @default(now())
  expenses           Expense[]        @relation("payer")
  personalLedger     PersonalLedger[]
  purchaseRequests   PurchaseRequest[]
  attendances        ExpenseAttendee[]
}

model Expense {
  id          String        @id @default(cuid())
  payerId     String
  payer       User          @relation("payer", fields: [payerId], references: [id])
  category    Category
  amount      Int
  paidAt      DateTime
  merchant    String
  items       String?
  memo        String?
  dinnerRound String?
  status      ExpenseStatus @default(ACTIVE)
  yearMonth   String        // "2026-05"
  createdAt   DateTime      @default(now())
  attachments Attachment[]
  attendees   ExpenseAttendee[]
  @@index([yearMonth, category])
  @@index([payerId, category])
}

model Attachment {
  id           String         @id @default(cuid())
  expenseId    String
  expense      Expense        @relation(fields: [expenseId], references: [id])
  type         AttachmentType
  filePath     String
  originalName String
  mimeType     String
  sizeBytes    Int
  createdAt    DateTime       @default(now())
}

model ExpenseAttendee {
  id        String  @id @default(cuid())
  expenseId String
  expense   Expense @relation(fields: [expenseId], references: [id])
  userId    String?
  user      User?   @relation(fields: [userId], references: [id])
  name      String
}

model PersonalLedger {
  id               String     @id @default(cuid())
  userId           String
  user             User       @relation(fields: [userId], references: [id])
  yearMonth        String
  type             LedgerType
  amount           Int        // 부호 있음
  relatedExpenseId String?
  relatedRequestId String?
  memo             String?
  createdAt        DateTime   @default(now())
  @@index([userId, yearMonth])
}

model CommonBudgetLedger {
  id               String           @id @default(cuid())
  category         Category         // TEAM_DINNER | COMMON_WELFARE
  yearMonth        String
  type             BudgetLedgerType
  amount           Int
  headcountAtGrant Int?
  relatedExpenseId String?
  memo             String?
  createdAt        DateTime         @default(now())
  @@index([category, yearMonth])
}

model PurchaseRequest {
  id              String         @id @default(cuid())
  requesterId     String
  requester       User           @relation(fields: [requesterId], references: [id])
  itemUrl         String
  quantity        Int
  estimatedAmount Int
  reservedAmount  Int
  status          PurchaseStatus @default(REQUESTED)
  batchId         String?
  createdAt       DateTime       @default(now())
}

model PurchaseBatch {
  id          String   @id @default(cuid())
  scheduledAt DateTime
  closedAt    DateTime?
  status      String   @default("OPEN")
  adminId     String?
  createdAt   DateTime @default(now())
}

model EditRequest {
  id              String       @id @default(cuid())
  expenseId       String
  requesterId     String
  type            RequestType
  reason          String
  proposedChanges Json?
  status          ReviewStatus @default(PENDING)
  reviewedById    String?
  reviewedAt      DateTime?
  createdAt       DateTime     @default(now())
}

model MonthlyClose {
  id           String      @id @default(cuid())
  yearMonth    String      @unique          // "2026-05" — 마감의 단일 진실
  status       CloseStatus @default(CLOSED) // 행은 마감 시 생성되므로 기본 CLOSED
  closedById   String?                      // 마감 실행 관리자(soft pointer)
  closedAt     DateTime?
  reopenedById String?                      // 마지막 해제 관리자(soft pointer, Story 5.3 AC6)
  reopenedAt   DateTime?
  createdAt    DateTime    @default(now())
  updatedAt    DateTime    @updatedAt
}

model CronJobLog {
  id              String    @id @default(cuid())
  jobType         JobType
  targetYearMonth String
  status          JobStatus
  detail          Json?
  startedAt       DateTime  @default(now())
  finishedAt      DateTime?
  @@index([jobType, targetYearMonth])
}

model ScheduleConfig {
  id          String   @id @default("singleton")
  weekday     Int      @default(1)   // 0=일 ~ 6=토 (기본 월요일)
  cutoffTime  String   @default("11:00")
  updatedById String?
  updatedAt   DateTime @updatedAt
}
```

> **돈 계산은 정수(KRW)로만.** 부동소수점(`Float`) 금액 금지. 일할계산의 100원 절상도 정수 연산으로 처리한다.
