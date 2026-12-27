import "dotenv/config";

import { prisma } from "../src/config/prisma.js";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const MATCH_ID = "demo";

async function resetDemoMatch() {
    if (!process.env.DATABASE_URL) {
        throw new Error("DATABASE_URL is missing.");
    }

    if (process.env.DEMO_RESET_BRANCH !== "krikbuzz-staging") {
        throw new Error("Refusing reset. Verify the Neon dashboard branch, then set DEMO_RESET_BRANCH=krikbuzz-staging explicitly.");
    }

    const databaseUrl = new URL(process.env.DATABASE_URL);
    const host = databaseUrl.hostname;

    console.log("\n========== DEMO MATCH RESET ==========");
    console.log("Match ID:", MATCH_ID);

    if (!host.endsWith(".neon.tech")) {
        throw new Error(
            "Safety check failed: this script is intended for Neon staging."
        );
    }

    const match = await prisma.match.findUnique({
        where: { id: MATCH_ID }
    });

    if (!match) {
        throw new Error("Demo match does not exist.");
    }

    console.log("Match:", match.teamA, "vs", match.teamB);
    console.log("Current innings:", match.currentInnings);

    const rl = createInterface({ input, output });

    const confirmation = await rl.question(
        '\nVerify in Neon that this is krikbuzz-staging.\nType RESET DEMO STAGING to continue: '
    );

    rl.close();

    if (confirmation !== "RESET DEMO STAGING") {
        console.log("\nReset cancelled. No data was deleted.");
        return;
    }

    const results = await prisma.$transaction(
        async (tx) => {

            // Delete only data belonging to the demo match.
            const predictions = await tx.prediction.deleteMany({
                where: { matchId: MATCH_ID }
            });

            const messages = await tx.chatMessage.deleteMany({
                where: { matchId: MATCH_ID }
            });

            const summaries = await tx.inningsSummary.deleteMany({
                where: { matchId: MATCH_ID }
            });

            // Related PushDelivery records are removed by
            // the Ball -> PushDelivery cascade.
            const balls = await tx.ball.deleteMany({
                where: { matchId: MATCH_ID }
            });

            // Keep the original demo match, but restart its innings.
            const updatedMatch = await tx.match.update({
                where: { id: MATCH_ID },
                data: {
                    status: "LIVE",
                    currentInnings: 1
                }
            });

            return {
                predictions: predictions.count,
                messages: messages.count,
                summaries: summaries.count,
                balls: balls.count,
                match: updatedMatch
            };
        },
        {
            maxWait: 15000,
            timeout: 30000
        }
    );

    console.log("\n========== RESET SUCCESSFUL ==========");

    console.log("Balls deleted:", results.balls);
    console.log("Predictions deleted:", results.predictions);
    console.log("Chat messages deleted:", results.messages);
    console.log("Innings summaries deleted:", results.summaries);

    console.log("\nDemo match reset:");
    console.log(results.match.teamA, "vs", results.match.teamB);
    console.log("Current innings:", results.match.currentInnings);
    console.log("Status:", results.match.status);

    console.log("\nUser accounts and authentication were preserved.");
}

resetDemoMatch()
    .catch((error) => {
        console.error("\nDemo reset failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
