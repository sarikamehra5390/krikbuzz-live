import { WebSocket } from "ws";

const DEFAULTS = {
    replayPageSize: 500,
    maxPendingBalls: 2000,
    maxBufferedBytes: 1024 * 1024
};

export const createMatchFanout = (loadBalls, limits = {}) => {
    const config = { ...DEFAULTS, ...limits };
    const rooms = new Map();

    const remove = (client, code = 1013, reason = "Client is too slow") => {
        if (!client.active) return;
        client.active = false;
        const room = rooms.get(client.matchId);
        room?.delete(client);
        if (room?.size === 0) rooms.delete(client.matchId);
        if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
            try { client.ws.close(code, reason); } catch { client.ws.terminate?.(); }
        }
    };

    const send = (client, message) => {
        if (!client.active || client.ws.readyState !== WebSocket.OPEN) return false;
        if ((client.ws.bufferedAmount || 0) > config.maxBufferedBytes) {
            remove(client, 1013, "Client exceeded the live-feed buffer limit");
            return false;
        }
        try {
            client.ws.send(JSON.stringify(message), (error) => {
                if (error) remove(client, 1011, "Delivery failed");
            });
            return true;
        } catch {
            remove(client, 1011, "Delivery failed");
            return false;
        }
    };

    const sendBall = (client, ball) => {
        if (Number(ball.seq) <= client.lastSeq) return true;
        if (!send(client, { ...ball, type: "ball" })) return false;
        client.lastSeq = Number(ball.seq);
        return true;
    };

    const addPending = (client, ball) => {
        const seq = Number(ball.seq);
        if (!Number.isSafeInteger(seq) || seq <= client.lastSeq) return;
        client.pending.set(seq, ball);
        if (client.pending.size > config.maxPendingBalls) {
            remove(client, 1013, "Live-feed replay buffer exceeded its limit");
        }
    };

    const flushContiguous = (client) => {
        while (client.active && client.pending.has(client.lastSeq + 1)) {
            const ball = client.pending.get(client.lastSeq + 1);
            client.pending.delete(client.lastSeq + 1);
            if (!sendBall(client, ball)) return;
        }
    };

    const replay = async (client) => {
        if (!client.active || client.replayPromise) return client.replayPromise;
        client.replaying = true;
        client.replayPromise = (async () => {
            let cursor = client.lastSeq;
            while (client.active) {
                const page = await loadBalls(client.matchId, cursor, config.replayPageSize);
                if (!Array.isArray(page) || page.length === 0) break;
                for (const ball of page) {
                    if (Number(ball.seq) > client.lastSeq) sendBall(client, ball);
                    if (!client.active) break;
                    cursor = Math.max(cursor, Number(ball.seq));
                }
                if (!client.active || page.length < config.replayPageSize) break;
            }
            if (!client.active) return;
            // Replay and live events share the pending map. Drain only contiguous
            // sequence numbers before the synchronous transition to live mode.
            for (const [seq, ball] of [...client.pending.entries()].sort((a, b) => a[0] - b[0])) {
                if (seq <= client.lastSeq) client.pending.delete(seq);
                else if (seq === client.lastSeq + 1) {
                    client.pending.delete(seq);
                    if (!sendBall(client, ball)) return;
                }
            }
            client.replaying = false;
            flushContiguous(client);
            // A later sequence can arrive before a missing persisted event. The
            // next lower event will flush it; otherwise retry the DB gap once.
            const lowestPending = Math.min(...client.pending.keys());
            if (Number.isFinite(lowestPending) && lowestPending > client.lastSeq + 1) {
                queueMicrotask(() => { if (client.active) void replay(client); });
            }
        })().catch((error) => {
            console.error("Ball replay failed:", error.message);
            remove(client, 1011, "Ball replay failed");
        }).finally(() => { client.replayPromise = null; });
        return client.replayPromise;
    };

    const connect = async (ws, matchId, since = 0) => {
        const client = { ws, matchId, lastSeq: since, pending: new Map(), replaying: true, replayPromise: null, active: true };
        if (!rooms.has(matchId)) rooms.set(matchId, new Set());
        rooms.get(matchId).add(client);
        ws.on("close", () => remove(client, 1000, "Connection closed"));
        ws.on("error", () => remove(client, 1011, "Connection error"));
        await replay(client);
        if (client.active) send(client, { type: "ready", matchId, seq: client.lastSeq });
        return client;
    };

    const publishBall = (ball) => {
        const room = rooms.get(ball.matchId);
        if (!room) return 0;
        let delivered = 0;
        for (const client of room) {
            const seq = Number(ball.seq);
            if (!client.active || !Number.isSafeInteger(seq) || seq <= client.lastSeq) continue;
            if (client.replaying || seq !== client.lastSeq + 1) {
                addPending(client, ball);
                if (!client.replaying) void replay(client);
            } else if (sendBall(client, ball)) {
                delivered++;
                flushContiguous(client);
            }
        }
        return delivered;
    };

    const publishEvent = (matchId, event) => {
        let delivered = 0;
        for (const client of rooms.get(matchId) || []) if (send(client, event)) delivered++;
        return delivered;
    };

    return {
        connect,
        publishBall,
        publishEvent,
        getLocalClientCount: (matchId) => rooms.get(matchId)?.size ?? 0,
        close: () => { for (const room of rooms.values()) for (const client of room) remove(client, 1001, "Server shutting down"); }
    };
};
