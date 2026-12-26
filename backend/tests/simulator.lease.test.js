import test from "node:test";
import assert from "node:assert/strict";
import { createSimulatorLeaseManager } from "../src/services/simulator/lease-manager.js";

test("simulator lease elects one owner, renews it, and transfers after release or expiry", async () => {
    let clock = new Date("2026-12-25T12:00:00Z");
    const rows = new Map(); let tail = Promise.resolve();
    const tx = { simulatorLease: {
        updateMany: async ({ where, data }) => {
            const row = rows.get(where.id);
            const eligible = row && (row.owner === where.OR[0].owner || row.expiresAt <= where.OR[1].expiresAt.lte);
            if (!eligible) return { count: 0 };
            Object.assign(row, data); return { count: 1 };
        },
        create: async ({ data }) => {
            if (rows.has(data.id)) { const error = new Error("unique"); error.code = "P2002"; throw error; }
            rows.set(data.id, data); return data;
        },
        deleteMany: async ({ where }) => {
            if (rows.get(where.id)?.owner !== where.owner) return { count: 0 };
            rows.delete(where.id); return { count: 1 };
        }
    } };
    const transaction = (callback) => {
        const current = tail.then(() => callback(tx)); tail = current.catch(() => {}); return current;
    };
    const ownerA = createSimulatorLeaseManager({ transaction, owner: "instance-a", now: () => clock });
    const ownerB = createSimulatorLeaseManager({ transaction, owner: "instance-b", now: () => clock });
    assert.deepEqual(await Promise.all([ownerA.renew(), ownerB.renew()]), [true, false]);
    assert.equal(await ownerA.renew(), true);
    await ownerA.release();
    assert.equal(await ownerB.renew(), true);
    clock = new Date(clock.getTime() + 16000);
    assert.equal(await ownerA.renew(), true);
    assert.equal(rows.get("demo").owner, "instance-a");
});
