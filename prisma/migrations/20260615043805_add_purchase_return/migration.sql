-- AlterEnum
ALTER TYPE "AttachmentType" ADD VALUE 'RETURN';

-- AlterEnum
ALTER TYPE "PurchaseStatus" ADD VALUE 'RETURN_REQUESTED';

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "returnReason" TEXT,
ADD COLUMN     "returnRequestedAt" TIMESTAMP(3),
ADD COLUMN     "returnedAt" TIMESTAMP(3);
