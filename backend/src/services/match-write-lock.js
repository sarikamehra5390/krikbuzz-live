import { prisma } from "../config/prisma.js";

// Delivery writers (simulator or a future provider adapter) must use this
// transaction lock so one match cannot receive concurrent source writes.
export const withMatchDeliveryWriteLock = (matchId, operation) => prisma.$transaction(
    async (tx) => {
        await tx.$queryRaw`
            WITH advisory_lock AS MATERIALIZED (
                SELECT pg_advisory_xact_lock(hashtext(${`match-delivery-write:${matchId}`}))
            )
            SELECT 1 AS acquired FROM advisory_lock
        `;
        return operation(tx);
    },
    { maxWait: 10000, timeout: 15000 }
);
