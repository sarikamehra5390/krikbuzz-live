import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createMatchFanout } from "../src/services/websocket/fanout.js";

class FakeSocket extends EventEmitter {
    readyState = 1;
    bufferedAmount = 0;
    messages = [];
    closed = false;
    send(value, callback) { this.messages.push(JSON.parse(value)); callback?.(); }
    close() { this.closed = true; this.readyState = 3; this.emit("close"); }
}

const waitUntil = async (condition) => {
    const end = Date.now() + 1000;
    while (!condition()) {
        if (Date.now() >= end) throw new Error("Timed out waiting for fanout state");
        await new Promise((resolve) => setTimeout(resolve, 1));
    }
};

test("replay is delivered before a ball published during the replay query", async () => {
    let release;
    let started;
    const queryStarted = new Promise((resolve) => { started = resolve; });
    const rows = [{ seq: 11, matchId: "demo" }];
    const fanout = createMatchFanout(async (_id, since) => {
        if (since === 10) {
            started();
            await new Promise((resolve) => { release = resolve; });
        }
        return rows.filter((ball) => ball.seq > since);
    });
    const socket = new FakeSocket();
    const connecting = fanout.connect(socket, "demo", 10);
    await queryStarted;
    rows.push({ seq: 12, matchId: "demo" });
    fanout.publishBall(rows[1]);
    release();
    await connecting;
    assert.deepEqual(socket.messages.filter((message) => message.type === "ball").map((message) => message.seq), [11, 12]);
});

test("a late lower sequence is replayed before a higher live event and duplicates are ignored", async () => {
    const rows = [];
    const fanout = createMatchFanout(async (_id, since) => rows.filter((ball) => ball.seq > since));
    const socket = new FakeSocket();
    await fanout.connect(socket, "demo", 0);
    rows.push({ seq: 1, matchId: "demo" }, { seq: 2, matchId: "demo" });
    fanout.publishBall(rows[1]);
    await waitUntil(() => socket.messages.filter((message) => message.type === "ball").length === 2);
    fanout.publishBall(rows[0]);
    fanout.publishBall(rows[1]);
    assert.deepEqual(socket.messages.filter((message) => message.type === "ball").map((message) => message.seq), [1, 2]);
});

test("closed clients are removed from their match room", async () => {
    const fanout = createMatchFanout(async () => []);
    const socket = new FakeSocket();
    await fanout.connect(socket, "demo", 0);
    assert.equal(fanout.getLocalClientCount("demo"), 1);
    socket.close();
    assert.equal(fanout.getLocalClientCount("demo"), 0);
});

test("slow consumers are disconnected when buffered bytes exceed the cap", async () => {
    const fanout = createMatchFanout(async () => [], { maxBufferedBytes: 100 });
    const socket = new FakeSocket();
    await fanout.connect(socket, "demo", 0);
    socket.bufferedAmount = 101;
    fanout.publishBall({ seq: 1, matchId: "demo" });
    assert.equal(socket.closed, true);
    assert.equal(fanout.getLocalClientCount("demo"), 0);
});
