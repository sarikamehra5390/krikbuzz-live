import "dotenv/config";
import { WebSocket } from "ws";
import { prisma } from "../src/config/prisma.js";

const PORTS = [5000, 5001];
const MATCH_ID = "demo";

const sleep = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

async function getLatestSequence() {
    const ball = await prisma.ball.findFirst({
        where: { matchId: MATCH_ID },
        orderBy: { seq: "desc" },
        select: { seq: true }
    });

    return Number(ball?.seq ?? 0);
}

function connectClient(port, since) {
    const socket = new WebSocket(
        `ws://localhost:${port}/ws?matchId=${MATCH_ID}&since=${since}`
    );

    const state = {
        port,
        socket,
        sequences: [],
        ready: false
    };

    state.readyPromise = new Promise((resolve, reject) => {
        const timeout = setTimeout(
            () => reject(new Error(`Port ${port} connection timeout`)),
            15000
        );

        socket.on("message", (raw) => {
            let message;

            try {
                message = JSON.parse(raw.toString());
            } catch {
                return;
            }

            if (message.type === "ready" && !state.ready) {
                state.ready = true;
                clearTimeout(timeout);

                console.log(`[${port}] WebSocket ready`);
                resolve();
            }

            if (message.type === "ball") {
                state.sequences.push(Number(message.seq));
                console.log(`[${port}] Ball received: ${message.seq}`);
            }
        });

        socket.on("error", (error) => {
            clearTimeout(timeout);
            reject(error);
        });
    });

    return state;
}

async function main() {
    const clients = [];

    try {
        const initialSeq = await getLatestSequence();

        console.log("Initial sequence:", initialSeq);

        for (const port of PORTS) {
            clients.push(connectClient(port, initialSeq));
        }

        await Promise.all(
            clients.map((client) => client.readyPromise)
        );

        const barrier = await getLatestSequence();

        console.log("Test begins after sequence:", barrier);
        console.log("Waiting for a new ball from the simulator...");

        const deadline = Date.now() + 25000;

        while (Date.now() < deadline) {
            const receivedByBoth = clients.every((client) =>
                client.sequences.some((seq) => seq > barrier)
            );

            if (receivedByBoth) break;

            await sleep(250);
        }

        const first = new Set(
            clients[0].sequences.filter((seq) => seq > barrier)
        );

        const shared = clients[1].sequences.filter(
            (seq) => seq > barrier && first.has(seq)
        );

        console.log("\n========== G1 REDIS TEST ==========");

        console.log("Instance 5000:", [...first]);

        console.log(
            "Instance 5001:",
            clients[1].sequences.filter((seq) => seq > barrier)
        );

        if (shared.length > 0) {
            console.log("\nPASS: Both instances received the same live ball.");
            console.log("Matching sequence:", shared);
        } else {
            console.log("\nFAIL: Cross-instance event not verified.");
            process.exitCode = 1;
        }

    } catch (error) {
        console.error("Test failed:", error.message);
        process.exitCode = 1;

    } finally {
        for (const client of clients) {
            client.socket.terminate();
        }

        await prisma.$disconnect();
    }
}

main();