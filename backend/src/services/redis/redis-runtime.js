import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import { createRedisEventBus } from "./event-bus.js";

export const redisClient = process.env.REDIS_URL
    ? createClient({ url: process.env.REDIS_URL, socket: { reconnectStrategy: (retries) => Math.min(1000 * (retries + 1), 10000) } })
    : null;

redisClient?.on("error", (error) => console.error("Redis connection error:", error.message));
let publisherConnectPromise;

export const distributedRateLimitStore = redisClient ? (() => {
    let store;
    let windowMs = 10000;
    const getStore = () => {
        if (!redisClient.isReady) throw new Error("Redis chat limiter is not connected");
        if (!store) {
            store = new RedisStore({ prefix: "krikbuzz:chat-limit:", sendCommand: (...args) => redisClient.sendCommand(args) });
            store.init({ windowMs });
        }
        return store;
    };
    return {
        localKeys: false,
        init: (options) => { windowMs = options.windowMs; store?.init(options); },
        get: (key) => getStore().get(key),
        increment: (key) => getStore().increment(key),
        decrement: (key) => getStore().decrement(key),
        resetKey: (key) => getStore().resetKey(key)
    };
})() : undefined;

export const connectRedisClient = async () => {
    if (!redisClient) return false;
    if (redisClient.isReady) return true;
    if (!redisClient.isOpen && !publisherConnectPromise) {
        publisherConnectPromise = redisClient.connect().catch((error) => {
            console.error("Redis client startup failed; process will continue:", error.message);
            return false;
        }).finally(() => { publisherConnectPromise = null; });
    }
    if (publisherConnectPromise) await publisherConnectPromise;
    return redisClient.isReady;
};

export const createRuntimeEventBus = (fanout) => {
    if (!redisClient) return null;
    const subscriber = redisClient.duplicate();
    subscriber.on("error", (error) => console.error("Redis subscriber error:", error.message));
    const bus = createRedisEventBus({ publisher: redisClient, subscriber, fanout, instanceId: `${process.pid}-${randomUUID()}` });
    void connectRedisClient().then(() => bus.start());
    return bus;
};

export const closeRedisClient = async () => {
    if (redisClient?.isOpen) await redisClient.quit().catch(() => {});
};
