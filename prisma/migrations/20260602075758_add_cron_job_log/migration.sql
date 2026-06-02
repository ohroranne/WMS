-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('MONTHLY_ROLLOVER', 'PURCHASE_BATCH');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('RUNNING', 'SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "CronJobLog" (
    "id" TEXT NOT NULL,
    "jobType" "JobType" NOT NULL,
    "targetYearMonth" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL,
    "detail" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "CronJobLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CronJobLog_jobType_targetYearMonth_idx" ON "CronJobLog"("jobType", "targetYearMonth");
