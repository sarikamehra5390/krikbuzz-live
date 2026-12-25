
import "dotenv/config";

import { prisma } from "./src/config/prisma.js";

import {
    generateBallCommentary
} from "./src/services/ai/commentary.service.js";

const runTest = async () => {
    try {
        // 1. Fetch the latest real ball from the demo match
        const ball = await prisma.ball.findFirst({
            where: {
                matchId: "demo"
            },
            orderBy: {
                seq: "desc"
            }
        });

        if (!ball) {
            throw new Error("No ball records found for demo match.");
        }

        console.log("\nTESTING GROQ COMMENTARY");
        console.log("-----------------------");

        console.log("Ball sequence:", ball.seq);
        console.log("Batter:", ball.batter);
        console.log("Bowler:", ball.bowler);
        console.log("Runs:", ball.totalRuns);
        console.log("Wicket:", ball.isWicket);

        // 2. Generate commentary using Groq
        const commentary = await generateBallCommentary(ball);

        console.log("\nGENERATED COMMENTARY:");
        console.log(commentary);

        console.log("\nSUCCESS: Groq commentary generated!");

    } catch (error) {
        console.error("\nCOMMENTARY TEST FAILED:");
        console.error(error.message);

        process.exitCode = 1;

    } finally {
        await prisma.$disconnect();
    }
};

runTest();
