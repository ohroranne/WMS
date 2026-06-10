-- CreateEnum
CREATE TYPE "BudgetLedgerType" AS ENUM ('GRANT', 'CARRYOVER', 'EXPIRE', 'SPEND', 'REFUND');

-- CreateTable
CREATE TABLE "CommonBudgetLedger" (
    "id" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "yearMonth" TEXT NOT NULL,
    "type" "BudgetLedgerType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "headcountAtGrant" INTEGER,
    "relatedExpenseId" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommonBudgetLedger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommonBudgetLedger_category_yearMonth_idx" ON "CommonBudgetLedger"("category", "yearMonth");
