-- CreateEnum
CREATE TYPE "Category" AS ENUM ('PERSONAL_SNACK', 'TEAM_DINNER', 'COMMON_WELFARE');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('ACTIVE', 'REFUNDED', 'VOID');

-- CreateEnum
CREATE TYPE "LedgerType" AS ENUM ('GRANT', 'CARRYOVER', 'EXPIRE', 'SPEND', 'REFUND', 'RESERVE', 'RESERVE_RELEASE', 'INITIAL_PRORATE');

-- CreateEnum
CREATE TYPE "AttachmentType" AS ENUM ('RECEIPT', 'PRODUCT');

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "payerId" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "merchant" TEXT NOT NULL,
    "items" TEXT,
    "memo" TEXT,
    "dinnerRound" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'ACTIVE',
    "yearMonth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "type" "AttachmentType" NOT NULL,
    "filePath" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalLedger" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "yearMonth" TEXT NOT NULL,
    "type" "LedgerType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "relatedExpenseId" TEXT,
    "relatedRequestId" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalLedger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Expense_yearMonth_category_idx" ON "Expense"("yearMonth", "category");

-- CreateIndex
CREATE INDEX "Expense_payerId_category_idx" ON "Expense"("payerId", "category");

-- CreateIndex
CREATE INDEX "Attachment_expenseId_idx" ON "Attachment"("expenseId");

-- CreateIndex
CREATE INDEX "PersonalLedger_userId_yearMonth_idx" ON "PersonalLedger"("userId", "yearMonth");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_payerId_fkey" FOREIGN KEY ("payerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalLedger" ADD CONSTRAINT "PersonalLedger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
