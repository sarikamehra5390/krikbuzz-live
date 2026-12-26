import { z } from "zod";
import { listPushSubscriptions, pushConfigured, subscribeToPush, unsubscribeFromPush } from "../services/push/push.service.js";

const subscriptionSchema = z.object({
    endpoint: z.string().url().max(2048),
    keys: z.object({ p256dh: z.string().min(8).max(512), auth: z.string().min(8).max(512) }),
    matchId: z.string().min(1).max(128).optional().nullable()
});

export const getPushConfig = (req, res) => res.status(200).json({ enabled: pushConfigured, publicKey: pushConfigured ? process.env.VAPID_PUBLIC_KEY : null });

export const getPushSubscriptions = async (req, res, next) => {
    try { return res.status(200).json({ subscriptions: await listPushSubscriptions(req.user.id) }); }
    catch (error) { next(error); }
};

export const createPushSubscription = async (req, res, next) => {
    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid push subscription." });
    try {
        if (!pushConfigured) return res.status(503).json({ message: "Wicket notifications are not configured." });
        const subscription = await subscribeToPush(req.user.id, parsed.data);
        return res.status(201).json({ subscription });
    } catch (error) { if ([404, 409].includes(error.statusCode)) return res.status(error.statusCode).json({ message: error.message }); next(error); }
};

export const deletePushSubscription = async (req, res, next) => {
    try {
        const count = await unsubscribeFromPush(req.user.id, req.params.id);
        return res.status(count ? 200 : 404).json({ removed: count > 0 });
    } catch (error) { next(error); }
};
