export const REDIS_EVENT_CHANNEL = "krikbuzz:match-events:v1";

export const createRedisEventBus = ({ publisher, subscriber, fanout, instanceId, logger = console }) => {
    let started = false;
    let connected = false;
    let subscribing = false;
    let subscriptionRegistered = false;

    const subscribe = async () => {
        if (connected || subscribing || !subscriber.isReady) return;
        if (subscriptionRegistered) { connected = true; return; }
        subscribing = true;
        try {
            await subscriber.subscribe(REDIS_EVENT_CHANNEL, receive);
            subscriptionRegistered = true;
            connected = true;
            logger.info("Redis match event subscription ready");
        } catch (error) {
            connected = false;
            logger.error("Redis event subscription unavailable; local WebSocket fanout remains active:", error.message);
        } finally { subscribing = false; }
    };

    const receive = (raw) => {
        try {
            const envelope = JSON.parse(raw);
            if (envelope.origin === instanceId || !envelope.event) return;
            const { event } = envelope;
            if (event.type === "ball") fanout.publishBall(event);
            else if (event.matchId) fanout.publishEvent(event.matchId, event);
        } catch (error) { logger.error("Invalid Redis match event:", error.message); }
    };

    const start = async () => {
        if (started) return connected;
        started = true;
        subscriber.on?.("ready", () => { void subscribe(); });
        subscriber.on?.("end", () => { connected = false; });
        try {
            if (!publisher.isOpen) await publisher.connect();
            if (!subscriber.isOpen) await subscriber.connect();
            await subscribe();
        } catch (error) { logger.error("Redis event bus unavailable; local WebSocket fanout remains active:", error.message); }
        return connected;
    };

    const publish = (event) => {
        const localCount = event.type === "ball"
            ? fanout.publishBall(event)
            : fanout.publishEvent(event.matchId, event);
        if (!publisher.isReady) return localCount;
        void publisher.publish(REDIS_EVENT_CHANNEL, JSON.stringify({ origin: instanceId, event })).catch((error) => {
            logger.error("Redis event publish failed; persisted event remains available for replay:", error.message);
        });
        return localCount;
    };

    const close = async () => {
        try { if (subscriber.isOpen) await subscriber.unsubscribe(REDIS_EVENT_CHANNEL); } catch {}
        try { if (subscriber.isOpen) await subscriber.quit(); } catch {}
        connected = false;
    };

    return { start, publish, close, get connected() { return connected; } };
};
