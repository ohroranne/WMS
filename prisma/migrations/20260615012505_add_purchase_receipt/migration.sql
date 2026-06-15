-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "requestId" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "receivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Attachment_requestId_idx" ON "Attachment"("requestId");
