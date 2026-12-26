import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { RedisStore } from "rate-limit-redis";
import { createRedisEventBus, REDIS_EVENT_CHANNEL } from "../src/services/redis/event-bus.js";

class FakeRedis extends EventEmitter {
    constructor(network) { super(); this.network = network; this.isOpen = true; this.isReady = true; this.handlers = new Map(); }
    async connect() { this.isOpen = true; this.isReady = true; }
    async subscribe(channel, callback) { this.handlers.set(channel, callback); this.network.add(this, channel, callback); }
    async unsubscribe(channel) { this.network.remove(this, channel); this.handlers.delete(channel); }
    async publish(channel, message) { for (const callback of this.network.handlers(channel)) callback(message); return this.network.handlers(channel).length; }
    async quit() { this.isOpen = false; this.isReady = false; }
}

const createNetwork = () => {
    const entries = new Map();
    return {
        add: (client, channel, callback) => { if (!entries.has(channel)) entries.set(channel, new Map()); entries.get(channel).set(client, callback); },
        remove: (client, channel) => entries.get(channel)?.delete(client),
        handlers: (channel) => [...(entries.get(channel)?.values() || [])]
    };
};

const makeFanout = () => {
    const balls = []; const events = [];
    return { balls, events, publishBall: (ball) => { balls.push(ball); return 1; }, publishEvent: (id, event) => { events.push({ id, event }); return 1; } };
};

test("Redis Pub/Sub fans one ball out to two instances without echoing to its publisher", async () => {
    const network = createNetwork(); const fanoutA = makeFanout(); const fanoutB = makeFanout();
    const busA = createRedisEventBus({ publisher: new FakeRedis(network), subscriber: new FakeRedis(network), fanout: fanoutA, instanceId: "A", logger: { info() {}, error() {} } });
    const busB = createRedisEventBus({ publisher: new FakeRedis(network), subscriber: new FakeRedis(network), fanout: fanoutB, instanceId: "B", logger: { info() {}, error() {} } });
    await Promise.all([busA.start(), busB.start()]);
    busA.publish({ type: "ball", matchId: "demo", seq: 4 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(fanoutA.balls.map((ball) => ball.seq), [4]);
    assert.deepEqual(fanoutB.balls.map((ball) => ball.seq), [4]);
    await Promise.all([busA.close(), busB.close()]);
});

test("Redis event bus falls back locally while disconnected and resumes remote delivery", async () => {
    const network = createNetwork(); const publisherA = new FakeRedis(network); const fanoutA = makeFanout(); const fanoutB = makeFanout();
    const busA = createRedisEventBus({ publisher: publisherA, subscriber: new FakeRedis(network), fanout: fanoutA, instanceId: "A", logger: { info() {}, error() {} } });
    const busB = createRedisEventBus({ publisher: new FakeRedis(network), subscriber: new FakeRedis(network), fanout: fanoutB, instanceId: "B", logger: { info() {}, error() {} } });
    await Promise.all([busA.start(), busB.start()]);
    publisherA.isReady = false;
    busA.publish({ type: "ball", matchId: "demo", seq: 5 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fanoutA.balls.length, 1);
    assert.equal(fanoutB.balls.length, 0);
    publisherA.isReady = true;
    busA.publish({ type: "ball", matchId: "demo", seq: 6 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(fanoutB.balls.map((ball) => ball.seq), [6]);
    await Promise.all([busA.close(), busB.close()]);
});

test("Redis subscriber reconnects and resubscribes after an initial connection failure", async () => {
    const network = createNetwork(); const publisher = new FakeRedis(network); const subscriber = new FakeRedis(network); subscriber.isReady = false; subscriber.isOpen = false;
    subscriber.connect = async () => { throw new Error("offline"); };
    const remoteFanout = makeFanout();
    const bus = createRedisEventBus({ publisher, subscriber, fanout: remoteFanout, instanceId: "B", logger: { info() {}, error() {} } });
    await bus.start();
    subscriber.isReady = true;
    subscriber.emit("ready");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(network.handlers(REDIS_EVENT_CHANNEL).length, 1);
    await bus.close();
});

test("Redis rate limit stores share one per-user counter", async () => {
    const counts = new Map();
    const sharedCommand = async (...args) => {
        if (args[0] === "SCRIPT") return "fake-sha";
        if (args[0] === "EVALSHA") {
            const key = args[3]; const count = (counts.get(key) || 0) + 1; counts.set(key, count); return [count, 10000];
        }
        throw new Error(`Unexpected command ${args[0]}`);
    };
    const first = new RedisStore({ sendCommand: sharedCommand, prefix: "test:" });
    const second = new RedisStore({ sendCommand: sharedCommand, prefix: "test:" });
    first.init({ windowMs: 10000 }); second.init({ windowMs: 10000 });
    assert.equal((await first.increment("user-1")).totalHits, 1);
    assert.equal((await second.increment("user-1")).totalHits, 2);
    assert.equal((await second.increment("user-2")).totalHits, 1);
});
