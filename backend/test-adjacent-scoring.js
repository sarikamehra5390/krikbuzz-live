
import "dotenv/config";

import { prisma } from "./src/config/prisma.js";
import { scoreCompletedOver } from "./src/services/prediction/prediction.service.js";
import { getMatchLeaderboard } from "./src/services/prediction/leaderboard.service.js";

const matchId = "demo";
const userId = "cmxyhsqbh0000l8yf0oifpom4";

let inningsNumber;
let overNumber;
let firstTestSeq;
let testDataCreated = false;

try {
    // 1. Verify that the demo match exists
    const match = await prisma.match.findUnique({
        where: { id: matchId }
    });

    if (!match) {
        throw new Error("Demo match does not exist.");
    }

    if (match.status !== "LIVE") {
        throw new Error("Demo match is not LIVE.");
    }

    // IMPORTANT: Set inningsNumber before using it
    inningsNumber = match.currentInnings;

    // 2. Verify that the test user exists
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true }
    });

    if (!user) {
        throw new Error("Test user does not exist.");
    }

    // 3. Find the latest sequence number across the match
    const latestBall = await prisma.ball.findFirst({
        where: { matchId },
        orderBy: { seq: "desc" },
        select: { seq: true }
    });

    // Find the latest over in the current innings
    const latestInningsBall = await prisma.ball.findFirst({
        where: {
            matchId,
            inningsNumber
        },
        orderBy: { seq: "desc" },
        select: { overNumber: true }
    });

    // Generate fresh test identifiers
    firstTestSeq = (latestBall?.seq ?? 0) + 1;
    overNumber = (latestInningsBall?.overNumber ?? 0) + 1;

    console.log("\nTEST CONFIGURATION:");
    console.log("Match:", matchId);
    console.log("User:", user.name);
    console.log("Innings:", inningsNumber);
    console.log("Test over:", overNumber);
    console.log("Starting sequence:", firstTestSeq);

    // 4. Ensure the selected over is empty
    const [ballCount, predictionCount] = await Promise.all([
        prisma.ball.count({
            where: {
                matchId,
                inningsNumber,
                overNumber
            }
        }),

        prisma.prediction.count({
            where: {
                matchId,
                inningsNumber,
                overNumber
            }
        })
    ]);

    if (ballCount !== 0 || predictionCount !== 0) {
        throw new Error(
            "Selected test over already contains balls or predictions."
        );
    }

    // 5. Six legal deliveries of 2 runs each = 12 runs
    const runs = [2, 2, 2, 2, 2, 2];

    await prisma.$transaction(async (tx) => {

        // Insert six test deliveries
        for (let i = 0; i < runs.length; i++) {
            await tx.ball.create({
                data: {
                    matchId,
                    seq: firstTestSeq + i,
                    inningsNumber,
                    overNumber,
                    deliveryNumber: i + 1,
                    batter: "Test Batter",
                    bowler: "Test Bowler",
                    runsOffBat: runs[i],
                    extras: 0,
                    totalRuns: runs[i],
                    isLegalDelivery: true,
                    isWicket: false
                }
            });
        }

        // Insert a non-adjacent prediction
        // Predicted bucket: 0-5
        // Expected actual bucket: 11+
        await tx.prediction.create({
            data: {
                userId,
                matchId,
                inningsNumber,
                overNumber,
                bucket: "0-5"
            }
        });
    });

    testDataCreated = true;

    console.log("\nSix test deliveries and one prediction created.");

    // 6. Call the actual scoring service
    const scoringResult = await scoreCompletedOver({
        matchId,
        inningsNumber,
        overNumber
    });

    console.log("\nSCORING RESULT:");
    console.log(JSON.stringify(scoringResult, null, 2));

    // 7. Fetch the scored prediction
    const savedPrediction = await prisma.prediction.findFirst({
        where: {
            matchId,
            inningsNumber,
            overNumber,
            userId
        }
    });

    console.log("\nSAVED PREDICTION:");
    console.log(JSON.stringify(savedPrediction, null, 2));

    // 8. Fetch the leaderboard
    const leaderboard = await getMatchLeaderboard(matchId);

    const testUserLeaderboard = leaderboard.find(
        player => player.userId === userId
    );

    console.log("\nTEST USER LEADERBOARD:");
    console.log(JSON.stringify(testUserLeaderboard, null, 2));

    // 9. Verify non-adjacent scoring
    if (
        scoringResult.scored !== true ||
        scoringResult.totalRuns !== 12 ||
        scoringResult.actualBucket !== "11+" ||
        scoringResult.scoredPredictions !== 1 ||
        savedPrediction?.bucket !== "0-5" ||
        savedPrediction?.points !== 0 ||
        savedPrediction?.scoredAt === null
    ) {
        throw new Error(
            "Non-adjacent prediction scoring test failed."
        );
    }

    console.log(
        "\nSUCCESS: Non-adjacent prediction correctly awarded 0 points!"
    );

} catch (error) {
    console.error("\nTEST FAILED:", error.message);
    process.exitCode = 1;

} finally {

    // 10. Remove temporary test records
    if (testDataCreated) {
        try {
            await prisma.$transaction(async (tx) => {

                await tx.prediction.deleteMany({
                    where: {
                        matchId,
                        inningsNumber,
                        overNumber
                    }
                });

                await tx.ball.deleteMany({
                    where: {
                        matchId,
                        inningsNumber,
                        overNumber
                    }
                });
            });

            console.log("\nTemporary test records cleaned up.");

        } catch (cleanupError) {
            console.error(
                "\nCleanup failed:",
                cleanupError.message
            );

            process.exitCode = 1;
        }
    }

    await prisma.$disconnect();
}
