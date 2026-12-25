
import { WebSocketServer, WebSocket } from "ws";
import { prisma } from "../../config/prisma.js";

const rooms = new Map();

// Send a JSON event to a connected WebSocket client
const sendEvent = (ws, event) => {
    if (ws.readyState !== WebSocket.OPEN) {
        return false;
    }

    try {
        ws.send(JSON.stringify(event));
        return true;
    } catch (error) {
        console.error("WebSocket send error:", error);
        return false;
    }
};

// Send a ball to one connected client
const sendBall = (client, ball) => {
    return sendEvent(client.ws, {
        ...ball,
        type: "ball"
    });
};

// Remove a client from its match room
const removeClient = (matchId, client) => {
    const room = rooms.get(matchId);

    if (!room) {
        return;
    }

    room.delete(client);

    if (room.size === 0) {
        rooms.delete(matchId);
    }
};

// Attach WebSocket server to existing HTTP server
export const attachWebSocketServer = (httpServer) => {

    const wss = new WebSocketServer({
        noServer: true
    });

    // Handle WebSocket upgrade requests
    httpServer.on("upgrade", (request, socket, head) => {

        let url;

        try {
            url = new URL(request.url, "http://localhost");
        } catch {
            socket.destroy();
            return;
        }

        if (url.pathname !== "/ws") {
            socket.destroy();
            return;
        }

        const matchId = url.searchParams.get("matchId");
        const sinceValue = url.searchParams.get("since") ?? "0";
        const since = Number(sinceValue);

        if (
            !matchId ||
            !/^\d+$/.test(sinceValue) ||
            !Number.isSafeInteger(since)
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
                since
            });
        });
    });

    // Handle a new fan connection
    wss.on("connection", async (ws, request, connectionData) => {

        const { matchId, since } = connectionData;

        let client = null;

        try {
            // Verify that the match exists
            const match = await prisma.match.findUnique({
                where: { id: matchId },
                select: { id: true }
            });

            if (!match) {
                ws.close(1008, "Match not found");
                return;
            }

            // Check whether client disconnected during the database query
            if (ws.readyState !== WebSocket.OPEN) {
                return;
            }

            // Create room if it doesn't exist
            if (!rooms.has(matchId)) {
                rooms.set(matchId, new Set());
            }

            const room = rooms.get(matchId);

            // Client state
            client = {
                ws,
                replaying: true,
                pendingBalls: [],
                lastSeq: since
            };

            // Add client before fetching replay.
            // This prevents missing balls generated during replay.
            room.add(client);

            // Register disconnect handler once
            ws.on("close", () => {
                removeClient(matchId, client);

                console.log(
                    `Fan disconnected from ${matchId}`
                );
            });

            // Register error handler once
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
                removeClient(matchId, client);
                return;
            }

            // Send missed balls first
            for (const ball of missedBalls) {

                if (ball.seq <= client.lastSeq) {
                    continue;
                }

                sendBall(client, ball);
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

                sendBall(client, ball);
                client.lastSeq = ball.seq;
            }

            // Clear pending balls and switch to live mode
            client.pendingBalls = [];
            client.replaying = false;

            console.log(
                `Replay completed for match ${matchId}`
            );

        } catch (error) {

            console.error(
                "WebSocket connection error:",
                error
            );

            if (client) {
                removeClient(matchId, client);
            }

            if (ws.readyState === WebSocket.OPEN) {
                ws.close(1011, "Internal server error");
            }
        }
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

        sendBall(client, ball);
        client.lastSeq = ball.seq;
    }
};


// Broadcast an approved chat message to every fan in a match
export const broadcastChatMessage = (message) => {

    const room = rooms.get(message.matchId);

    if (!room || room.size === 0) {
        return 0;
    }

    let deliveredCount = 0;

    for (const client of room) {

        if (client.ws.readyState !== WebSocket.OPEN) {
            continue;
        }

        const sent = sendEvent(client.ws, {
            ...message,
            type: "chat"
        });

        if (sent) {
            deliveredCount++;
        }
    }

    return deliveredCount;
};


// Broadcast generated commentary to connected fans
export const broadcastCommentary = (ball) => {

    const room = rooms.get(ball.matchId);

    if (!room || room.size === 0) {
        return 0;
    }

    let deliveredCount = 0;

    for (const client of room) {

        if (client.ws.readyState !== WebSocket.OPEN) {
            continue;
        }

        const sent = sendEvent(client.ws, {
            type: "commentary",
            matchId: ball.matchId,
            ballId: ball.id,
            seq: ball.seq,
            commentary: ball.commentary,
            commentaryStatus: ball.commentaryStatus
        });

        if (sent) {
            deliveredCount++;
        }
    }

    return deliveredCount;
};

