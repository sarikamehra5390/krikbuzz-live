import test from "node:test";
import assert from "node:assert/strict";
import { createPushService } from "../src/services/push/push.service.js";

const createDb = () => {
    const subscriptions = new Map(); const deliveries = new Set();
    return {
        subscriptions, deliveries,
        pushSubscription: {
            findUnique: async ({ where }) => [...subscriptions.values()].find((row) => row.endpoint === where.endpoint) || null,
            upsert: async ({ where, create, update }) => {
                let row = [...subscriptions.values()].find((item) => item.endpoint === where.endpoint);
                if (row) Object.assign(row, update);
                else { row = { id: `sub-${subscriptions.size + 1}`, ...create }; subscriptions.set(row.id, row); }
                return { id: row.id, matchId: row.matchId, createdAt: new Date() };
            },
            findMany: async ({ where }) => [...subscriptions.values()].filter((row) => !where?.OR || where.OR.some((condition) => condition.matchId === row.matchId)).map((row) => ({ ...row })),
            deleteMany: async ({ where }) => {
                const rows = [...subscriptions.values()].filter((row) => row.id === where.id && (!where.userId || row.userId === where.userId));
                rows.forEach((row) => subscriptions.delete(row.id));
                return { count: rows.length };
            }
        },
        pushDelivery: {
            create: async ({ data }) => {
                const key = `${data.ballId}:${data.subscriptionId}`;
                if (deliveries.has(key)) { const error = new Error("duplicate"); error.code = "P2002"; throw error; }
                deliveries.add(key); return { id: key };
            }
        },
        match: { findUnique: async () => ({ teamA: "India", teamB: "Australia" }) }
    };
};

const quiet = { error() {} };

test("push subscriptions are associated with their authenticated user and can be removed", async () => {
    const db = createDb(); const service = createPushService({ db, configured: true, send: async () => {}, logger: quiet });
    const subscription = await service.subscribe("user-a", { endpoint: "https://push.example/a", keys: { p256dh: "p256dh-value", auth: "auth-value" }, matchId: "demo" });
    assert.equal(db.subscriptions.get(subscription.id).userId, "user-a");
    assert.equal((await service.list("user-a")).length, 1);
    assert.equal(await service.unsubscribe("user-b", subscription.id), 0);
    assert.equal(await service.unsubscribe("user-a", subscription.id), 1);
});

test("a browser endpoint cannot be reassigned to another account", async () => {
    const db = createDb(); const service = createPushService({ db, configured: true, send: async () => {}, logger: quiet });
    const input = { endpoint: "https://push.example/private", keys: { p256dh: "p256dh-value", auth: "auth-value" } };
    await service.subscribe("user-a", input);
    await assert.rejects(service.subscribe("user-b", input), { statusCode: 409 });
    assert.equal([...db.subscriptions.values()][0].userId, "user-a");
});

test("wicket notifications are match scoped and deduplicated by ball and subscription", async () => {
    const db = createDb(); const sent = [];
    const service = createPushService({ db, configured: true, send: async (subscription, payload) => sent.push({ subscription, payload: JSON.parse(payload) }), logger: quiet });
    await service.subscribe("user-a", { endpoint: "https://push.example/global", keys: { p256dh: "p256dh-global", auth: "auth-global" } });
    await service.subscribe("user-b", { endpoint: "https://push.example/other", keys: { p256dh: "p256dh-other", auth: "auth-other" }, matchId: "other-match" });
    const ball = { id: "ball-9", matchId: "demo", isWicket: true, batter: "Batter", dismissedPlayer: "Batter", bowler: "Bowler" };
    await service.notifyWicket(ball);
    await service.notifyWicket(ball);
    assert.equal(sent.length, 1);
    assert.match(sent[0].payload.title, /India vs Australia/);
    assert.match(sent[0].payload.body, /Batter dismissed by Bowler/);
    assert.equal(sent[0].payload.url, "/?match=demo#overview");
});

test("expired push endpoints are removed after provider 410 responses", async () => {
    const db = createDb();
    const service = createPushService({ db, configured: true, send: async () => { const error = new Error("expired"); error.statusCode = 410; throw error; }, logger: quiet });
    await service.subscribe("user-a", { endpoint: "https://push.example/expired", keys: { p256dh: "p256dh-value", auth: "auth-value" } });
    await service.notifyWicket({ id: "ball-expired", matchId: "demo", isWicket: true, batter: "Batter", bowler: "Bowler" });
    assert.equal(db.subscriptions.size, 0);
});
