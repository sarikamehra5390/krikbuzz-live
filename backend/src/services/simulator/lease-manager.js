export const createSimulatorLeaseManager = ({ transaction, owner, leaseId = "demo", ttlMs = 15000, now = () => new Date() }) => ({
    renew: () => transaction(async (tx) => {
        const current = now();
        const expiresAt = new Date(current.getTime() + ttlMs);
        const updated = await tx.simulatorLease.updateMany({
            where: { id: leaseId, OR: [{ owner }, { expiresAt: { lte: current } }] },
            data: { owner, expiresAt }
        });
        if (updated.count === 1) return true;
        try {
            await tx.simulatorLease.create({ data: { id: leaseId, owner, expiresAt } });
            return true;
        } catch (error) {
            if (error.code === "P2002") return false;
            throw error;
        }
    }),
    release: () => transaction((tx) => tx.simulatorLease.deleteMany({ where: { id: leaseId, owner } }))
});
