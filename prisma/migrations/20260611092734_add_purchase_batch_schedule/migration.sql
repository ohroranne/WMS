-- CreateEnum
CREATE TYPE "PurchaseBatchStatus" AS ENUM ('PAID', 'CARRIED_OVER');

-- DropForeignKey
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_expenseId_fkey";

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "batchId" TEXT,
ALTER COLUMN "expenseId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PurchaseBatch" (
    "id" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "status" "PurchaseBatchStatus" NOT NULL,
    "totalAmount" INTEGER NOT NULL DEFAULT 0,
    "adminId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleConfig" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "weekday" INTEGER NOT NULL DEFAULT 1,
    "cutoffTime" TEXT NOT NULL DEFAULT '11:00',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Attachment_batchId_idx" ON "Attachment"("batchId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
