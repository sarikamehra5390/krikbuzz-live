CREATE TABLE "AiUsageDaily" (
    "day" DATE NOT NULL,
    "commentaryRequests" INTEGER NOT NULL DEFAULT 0,
    "askRequests" INTEGER NOT NULL DEFAULT 0,
    "moderationRequests" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiUsageDaily_pkey" PRIMARY KEY ("day")
);
