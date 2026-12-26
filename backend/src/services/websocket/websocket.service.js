import { WebSocket, WebSocketServer } from "ws";
import { prisma } from "../../config/prisma.js";
import { createMatchFanout } from "./fanout.js";
import { createRuntimeEventBus } from "../redis/redis-runtime.js";

let fanout;
let webSocketServer;
let eventBus;

// Attach one fanout hub to the existing HTTP server.
export const attachWebSocketServer = (httpServer) => {
    fanout = createMatchFanout((matchId, since, take) => prisma.ball.findMany({
        where: { matchId, seq: { gt: since } },
        orderBy: { seq: "asc" },
        take
    }));
    eventBus = createRuntimeEventBus(fanout);

    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
    const heartbeat = setInterval(() => {
        for (const client of wss.clients) {
            if (client.isAlive === false) { client.terminate(); continue; }
            client.isAlive = false;
            client.ping();
        }
    }, 30000);
    heartbeat.unref?.();
    httpServer.on("upgrade", (request, socket, head) => {
        let url;
        try { url = new URL(request.url, "http://localhost"); }
        catch { socket.destroy(); return; }
        if (url.pathname !== "/ws") { socket.destroy(); return; }
        const matchId = url.searchParams.get("matchId");
        const sinceValue = url.searchParams.get("since") ?? "0";
        const since = Number(sinceValue);
        if (!matchId || !/^\d+$/.test(sinceValue) || !Number.isSafeInteger(since)) {
            socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
            socket.destroy();
            return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws, matchId, since));
    });

    wss.on("connection", async (ws, matchId, since) => {
        try {
            const exists = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
            if (!exists) { ws.close(1008, "Match not found"); return; }
            await fanout.connect(ws, matchId, since);
        } catch (error) {
            console.error("WebSocket connection setup failed:", error.message);
            if (ws.readyState === WebSocket.OPEN) ws.close(1011, "Connection setup failed");
        }
    });

    wss.on("error", (error) => console.error("WebSocket server error:", error.message));
    wss.on("connection", (ws) => {
        ws.isAlive = true;
        ws.on("pong", () => { ws.isAlive = true; });
    });
    wss.on("close", () => clearInterval(heartbeat));
    wss.fanout = fanout;
    webSocketServer = wss;
    console.log("WebSocket server initialized");
    return wss;
};

export const closeWebSocketServer = () => new Promise((resolve) => {
    fanout?.close();
    void eventBus?.close();
    if (!webSocketServer) return resolve();
    webSocketServer.close(() => resolve());
    webSocketServer = undefined;
});

export const broadcastBall = (ball) => eventBus
    ? eventBus.publish({ ...ball, type: "ball" })
    : fanout?.publishBall(ball) ?? 0;

export const broadcastChatMessage = (message) => {
    const event = {
    ...message,
    type: "chat"
    };
    return eventBus ? eventBus.publish(event) : fanout?.publishEvent(message.matchId, event) ?? 0;
};

export const broadcastCommentary = (ball) => {
    const event = {
    type: "commentary",
    matchId: ball.matchId,
    ballId: ball.id,
    seq: ball.seq,
    commentary: ball.commentary,
    commentaryStatus: ball.commentaryStatus
    };
    return eventBus ? eventBus.publish(event) : fanout?.publishEvent(ball.matchId, event) ?? 0;
};
