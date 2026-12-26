import webPush from "web-push";
import { prisma } from "../../config/prisma.js";

export const pushConfigured = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
if (pushConfigured) webPush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);

export const createPushService = ({ db, send, configured = true, logger = console }) => ({
    async subscribe(userId, input) {
        if (!configured) throw new Error("Wicket notifications are not configured on this server.");
        if (input.matchId && !await db.match.findUnique({ where: { id: input.matchId }, select: { id: true } })) {
            const error = new Error("Match not found.");
            error.statusCode = 404;
            throw error;
        }
        const existing = await db.pushSubscription.findUnique({ where: { endpoint: input.endpoint }, select: { id: true, userId: true } });
        if (existing && existing.userId !== userId) {
            const error = new Error("This browser subscription belongs to another account.");
            error.statusCode = 409;
            throw error;
        }
        return db.pushSubscription.upsert({
            where: { endpoint: input.endpoint },
            create: { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, matchId: input.matchId ?? null },
            update: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, matchId: input.matchId ?? null },
            select: { id: true, matchId: true, createdAt: true }
        });
    },
    async unsubscribe(userId, subscriptionId) {
        const result = await db.pushSubscription.deleteMany({ where: { id: subscriptionId, userId } });
        return result.count;
    },
    async list(userId) {
        return db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, matchId: true, createdAt: true }, orderBy: { createdAt: "desc" } });
    },
    async notifyWicket(ball) {
        if (!configured || !ball.isWicket || !ball.id) return { attempted: 0 };
        const match = await db.match.findUnique({ where: { id: ball.matchId }, select: { teamA: true, teamB: true } });
        if (!match) return { attempted: 0 };
        const subscriptions = await db.pushSubscription.findMany({ where: { OR: [{ matchId: null }, { matchId: ball.matchId }] } });
        await Promise.all(subscriptions.map(async (subscription) => {
            try {
                await db.pushDelivery.create({ data: { ballId: ball.id, subscriptionId: subscription.id } });
            } catch (error) {
                if (error.code === "P2002") return;
                logger.error("Unable to claim wicket notification:", error.message);
                return;
            }
            const payload = JSON.stringify({
                title: `Wicket · ${match.teamA} vs ${match.teamB}`,
                body: `${ball.dismissedPlayer || ball.batter || "A batter"} dismissed by ${ball.bowler || "the bowler"}.`,
                url: `/?match=${encodeURIComponent(ball.matchId)}#overview`
            });
            try { await send({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload); }
            catch (error) {
                if ([404, 410].includes(error.statusCode)) {
                    await db.pushSubscription.deleteMany({ where: { id: subscription.id } }).catch(() => {});
                }
                logger.error("Wicket push delivery failed:", error.message);
            }
        }));
        return { attempted: subscriptions.length };
    }
});

const pushService = createPushService({
    db: prisma,
    configured: pushConfigured,
    send: (subscription, payload) => webPush.sendNotification(subscription, payload)
});

export const subscribeToPush = (...args) => pushService.subscribe(...args);
export const unsubscribeFromPush = (...args) => pushService.unsubscribe(...args);
export const listPushSubscriptions = (...args) => pushService.list(...args);
export const notifyWicket = (...args) => pushService.notifyWicket(...args);
