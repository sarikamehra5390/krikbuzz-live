
import { WebSocketServer, WebSocket } from "ws";
import { prisma } from "../../config/prisma.js";

const rooms = new Map();

// Send a ball to one connected client
const sendBall = (client, ball) => {
    if (client.readyState !== WebSocket.OPEN) {
        return;
    }

    client.send(JSON.stringify({
        type: "ball",
        ...ball
    }));
};

// Attach WebSocket server to existing HTTP server
export const attachWebSocketServer = (httpServer) => {

    const wss = new WebSocketServer({
        noServer: true
    });

    // Handle WebSocket upgrade requests
    httpServer.on("upgrade", (request, socket, head) => {

        const url = new URL(
            request.url,
            "http://localhost"
        );

        if (url.pathname !== "/ws") {
            socket.destroy();
            return;
        }

        const matchId = url.searchParams.get("matchId");
        const sinceValue = url.searchParams.get("since") ?? "0";

        if (
            !matchId ||
            !/^\d+$/.test(sinceValue) ||
            !Number.isSafeInteger(Number(sinceValue))
        ) {
            socket.write(
                "HTTP/1.1 400 Bad Request\r\n\r\n"
            );
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit("connection", ws, request, {
                matchId,
                since: Number(sinceValue)
            });
        });
    });

    // Handle a new fan connection
    wss.on("connection", async (ws, request, connectionData) => {

        const { matchId, since } = connectionData;

        // Verify that the match exists
        try {
            const match = await prisma.match.findUnique({
                where: { id: matchId },
                select: { id: true }
            });

            if (!match) {
                ws.close(1008, "Match not found");
                return;
            }

            // Create room if it doesn't exist
            if (!rooms.has(matchId)) {
                rooms.set(matchId, new Set());
            }

            const room = rooms.get(matchId);

            // Client state
            const client = {
                ws,
                replaying: true,
                pendingBalls: [],
                lastSeq: since
            };

            // Add client before fetching replay.
            // This prevents missing balls generated during replay.
            room.add(client);

            ws.on("close", () => {
               room.delete(client);

            if (room.size === 0) {
             rooms.delete(matchId);
             }

    console.log(`Fan disconnected from ${matchId}`);
});

ws.on("error", (error) => {
    console.error("WebSocket error:", error);
});

            console.log(
                `Fan connected to match ${matchId} after seq ${since}`
            );

            // Fetch missed balls
            const missedBalls = await prisma.ball.findMany({
                where: {
                    matchId,
                    seq: {
                        gt: since
                    }
                },
                orderBy: {
                    seq: "asc"
                }
            });

            if (ws.readyState !== WebSocket.OPEN) {
                room.delete(client);
                return;
            }

            // Send missed balls first
            for (const ball of missedBalls) {

                if (ball.seq <= client.lastSeq) {
                    continue;
                }

                sendBall(ws, ball);
                client.lastSeq = ball.seq;
            }

            // Sort balls received while replay was running
            client.pendingBalls.sort(
                (a, b) => a.seq - b.seq
            );

            // Send queued live balls after replay
            for (const ball of client.pendingBalls) {

                if (ball.seq <= client.lastSeq) {
                    continue;
                }

                sendBall(ws, ball);
                client.lastSeq = ball.seq;
            }

            client.pendingBalls = [];
            client.replaying = false;

            console.log(
                `Replay completed for match ${matchId}`
            );

        } catch (error) {
            console.error("WebSocket connection error:", error);
            ws.close(1011, "Internal server error");
        }

        // Remove disconnected clients
        ws.on("close", () => {
            const room = rooms.get(matchId);

            if (room) {
                for (const client of room) {
                    if (client.ws === ws) {
                        room.delete(client);
                        break;
                    }
                }

                if (room.size === 0) {
                    rooms.delete(matchId);
                }
            }

            console.log(`Fan disconnected from ${matchId}`);
        });

        ws.on("error", (error) => {
            console.error("WebSocket error:", error);
        });
    });

    console.log("WebSocket server initialized");

    return wss;
};


// Broadcast a newly saved ball to every fan
export const broadcastBall = (ball) => {

    const room = rooms.get(ball.matchId);

    if (!room || room.size === 0) {
        return;
    }

    for (const client of room) {

        if (client.ws.readyState !== WebSocket.OPEN) {
            continue;
        }

        // Queue live balls while replay is running
        if (client.replaying) {
            client.pendingBalls.push(ball);
            continue;
        }

        // Avoid duplicate or old deliveries
        if (ball.seq <= client.lastSeq) {
            continue;
        }

        sendBall(client.ws, ball);
        client.lastSeq = ball.seq;
    }
};
