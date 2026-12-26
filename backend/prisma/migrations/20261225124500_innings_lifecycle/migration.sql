CREATE TYPE "InningsSummaryStatus" AS ENUM ('PENDING', 'PROCESSING', 'GENERATED', 'FAILED');

ALTER TABLE "InningsSummary"
ADD COLUMN "status" "InningsSummaryStatus" NOT NULL DEFAULT 'PENDING';

CREATE TABLE "SimulatorLease" (
    "id" TEXT NOT NULL DEFAULT 'demo',
    "owner" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SimulatorLease_pkey" PRIMARY KEY ("id")
);
