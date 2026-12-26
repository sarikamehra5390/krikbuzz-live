import { prisma } from "../../config/prisma.js";

const fields = {
    commentary: "commentaryRequests",
    ask: "askRequests",
    moderation: "moderationRequests",
    summary: "summaryRequests"
};

const utcDay = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

// Atomically spend one daily provider request. Limits are per UTC day and
// persist across backend restarts and horizontally scaled instances.
export const consumeAiDailyBudget = async (category, limit) => {
    const field = fields[category];
    if (!field) throw new Error("Unknown AI usage category");
    const max = Number(limit);
    if (!Number.isSafeInteger(max) || max < 1) return false;
    const day = utcDay();
    return prisma.$transaction(async (tx) => {
        await tx.aiUsageDaily.upsert({
            where: { day },
            create: { day },
            update: {}
        });
        const result = await tx.aiUsageDaily.updateMany({
            where: { day, [field]: { lt: max } },
            data: { [field]: { increment: 1 } }
        });
        return result.count === 1;
    });
};
