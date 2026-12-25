
import { prisma } from "../../config/prisma.js";

import {
    broadcastBall,
    broadcastCommentary
} from "../websocket/websocket.service.js";

import {
    scoreCompletedOver
} from "../prediction/prediction.service.js";

import {
    generateCommentariesForBalls
} from "../ai/commentary.service.js";


// Demo players
const batters = [
    "Rohit Sharma",
    "Virat Kohli",
    "Shubman Gill",
    "KL Rahul",
    "Hardik Pandya"
];

const bowlers = [
    "Mitchell Starc",
    "Pat Cummins",
    "Josh Hazlewood",
    "Adam Zampa"
];


// Commentary batch configuration
const COMMENTARY_BATCH_SIZE = 3;

// Keep some API quota available for development testing
const MAX_COMMENTARY_REQUESTS_PER_PROCESS = 90;

let commentaryRequests = 0;

// Commentary queue
const pendingCommentaryBalls = [];

let commentaryBatchRunning = false;
let commentaryFlushTimer = null;
let forceCommentaryFlush = false;

const COMMENTARY_FLUSH_DELAY_MS = 6000;

// Generate a random delivery
const generateRandomBall = () => {

    const outcomes = [
        { runs: 0, probability: 25 },
        { runs: 1, probability: 35 },
        { runs: 2, probability: 10 },
        { runs: 3, probability: 3 },
        { runs: 4, probability: 15 },
        { runs: 6, probability: 8 },
        { runs: "WIDE", probability: 2 },
        { runs: "WICKET", probability: 2 }
    ];

    const random = Math.random() * 100;

    let cumulative = 0;

    for (const outcome of outcomes) {

        cumulative += outcome.probability;

        if (random < cumulative) {
            return outcome.runs;
        }
    }

    return 0;
};


// Generate deterministic fallback commentary
const generateFallbackCommentary = (ball) => {

    if (ball.isWicket) {
        return `${ball.dismissedPlayer || ball.batter} is dismissed by ${ball.bowler}.`;
    }

    if (ball.extraType === "WIDE") {
        return `A wide delivery from ${ball.bowler} adds ${ball.totalRuns} extra run(s).`;
    }

    if (ball.totalRuns === 0) {
        return `${ball.bowler} bowls a dot ball to ${ball.batter}.`;
    }

    return `${ball.batter} scores ${ball.totalRuns} run(s) from the delivery.`;
};


// Generate, save and broadcast commentary for one batch
const processCommentaryBatch = async (balls) => {

    let commentaryMap = null;

    // 1. Attempt AI commentary generation
    try {

        if (
            commentaryRequests >=
            MAX_COMMENTARY_REQUESTS_PER_PROCESS
        ) {
            throw new Error(
                "Commentary API request budget exhausted."
            );
        }

        // Count one request for the entire batch
        commentaryRequests++;

        console.log(
            `Generating AI commentary for batch: ${balls[0].seq}-${balls[balls.length - 1].seq}`
        );

        commentaryMap = await generateCommentariesForBalls(balls);

    } catch (error) {

        console.error(
            "AI commentary unavailable:",
            error.message
        );
    }

    // 2. Save each commentary independently
    for (const ball of balls) {

        const aiCommentary = commentaryMap?.get(ball.seq);

        const commentary = aiCommentary ||
            generateFallbackCommentary(ball);

        // GENERATED means AI text.
        // FAILED means deterministic fallback text.
        const commentaryStatus = aiCommentary
            ? "GENERATED"
            : "FAILED";

        try {

            // Save commentary in PostgreSQL
            const updatedBall = await prisma.ball.update({
                where: {
                    id: ball.id
                },

                data: {
                    commentary,
                    commentaryStatus
                }
            });

            // Broadcast commentary separately from the ball
            broadcastCommentary(updatedBall);

            console.log(
                `Commentary ${commentaryStatus} for ball ${ball.seq}: ${commentary}`
            );

        } catch (error) {

            console.error(
                `Unable to save commentary for ball ${ball.seq}:`,
                error.message
            );
        }
    }
};

const scheduleCommentaryFlush = () => {
    if (commentaryFlushTimer) {
        return;
    }

    commentaryFlushTimer = setTimeout(() => {
        commentaryFlushTimer = null;

        // Process even if fewer than three balls are waiting
        void processCommentaryQueue(true);

    }, COMMENTARY_FLUSH_DELAY_MS);
};


// Process queued commentary batches sequentially
const processCommentaryQueue = async (flushPartial = false) => {

    if (flushPartial) {
        forceCommentaryFlush = true;
    }

    if (commentaryBatchRunning) {
        return;
    }

    commentaryBatchRunning = true;

    try {

        while (
            pendingCommentaryBalls.length >= COMMENTARY_BATCH_SIZE ||
            (forceCommentaryFlush && pendingCommentaryBalls.length > 0)
        ) {

            const batchSize = Math.min(
                COMMENTARY_BATCH_SIZE,
                pendingCommentaryBalls.length
            );

            const batch = pendingCommentaryBalls.splice(
                0,
                batchSize
            );

            // Reset force flag when processing a partial batch
            if (batchSize < COMMENTARY_BATCH_SIZE) {
                forceCommentaryFlush = false;
            }

            if (commentaryFlushTimer) {
                clearTimeout(commentaryFlushTimer);
                commentaryFlushTimer = null;
            }

            await processCommentaryBatch(batch);
        }

    } catch (error) {

        console.error(
            "Commentary queue error:",
            error.message
        );

    } finally {

        commentaryBatchRunning = false;

        if (
            pendingCommentaryBalls.length >= COMMENTARY_BATCH_SIZE ||
            forceCommentaryFlush
        ) {
            void processCommentaryQueue();

        } else if (pendingCommentaryBalls.length > 0) {
            scheduleCommentaryFlush();
        }
    }
};

// Add a ball to the commentary queue
const queueBallForCommentary = (ball) => {

    pendingCommentaryBalls.push(ball);

    if (
        pendingCommentaryBalls.length >= COMMENTARY_BATCH_SIZE
    ) {

        if (commentaryFlushTimer) {
            clearTimeout(commentaryFlushTimer);
            commentaryFlushTimer = null;
        }

        void processCommentaryQueue();

    } else {
        scheduleCommentaryFlush();
    }
};


// Score a completed over without blocking ball broadcasting
const processOverScoring = async (ball) => {

    try {

        const scoringResult = await scoreCompletedOver({
            matchId: ball.matchId,
            inningsNumber: ball.inningsNumber,
            overNumber: ball.overNumber
        });

        console.log(
            "Over scoring result:",
            scoringResult
        );

    } catch (error) {

        console.error("Over scoring failed:", error);
    }
};


// Generate and save one ball
export const simulateBall = async () => {

    const match = await prisma.match.findUnique({
        where: {
            id: "demo"
        }
    });

    if (!match || match.status !== "LIVE") {
        return null;
    }

    // Get latest sequence number
    const latestBall = await prisma.ball.findFirst({
        where: {
            matchId: "demo"
        },

        orderBy: {
            seq: "desc"
        }
    });

    const seq = (latestBall?.seq ?? 0) + 1;

    // Count legal deliveries in current innings
    const legalBalls = await prisma.ball.count({
        where: {
            matchId: "demo",
            inningsNumber: match.currentInnings,
            isLegalDelivery: true
        }
    });

    const overNumber = Math.floor(legalBalls / 6) + 1;

    const deliveryNumber = (legalBalls % 6) + 1;

    const outcome = generateRandomBall();

    let runsOffBat = 0;
    let extras = 0;
    let extraType = null;
    let isLegalDelivery = true;
    let isWicket = false;

    if (outcome === "WIDE") {

        extras = 1;
        extraType = "WIDE";
        isLegalDelivery = false;

    } else if (outcome === "WICKET") {

        isWicket = true;

    } else {

        runsOffBat = outcome;
    }

    // Save the ball in PostgreSQL
    const ball = await prisma.ball.create({

        data: {
            matchId: "demo",
            seq,
            inningsNumber: match.currentInnings,
            overNumber,
            deliveryNumber,
            batter: batters[0],
            bowler: bowlers[0],
            runsOffBat,
            extras,
            totalRuns: runsOffBat + extras,
            extraType,
            isLegalDelivery,
            isWicket,
            dismissedPlayer: isWicket ? batters[0] : null,
            wicketType: isWicket ? "BOWLED" : null
        }
    });

    // FIRST: Broadcast the ball immediately
    broadcastBall(ball);

    console.log(
        `Ball ${ball.seq}: ${ball.totalRuns} runs | ${overNumber}.${deliveryNumber}`
    );

    // SECOND: Queue commentary without blocking live delivery
    queueBallForCommentary(ball);

    // THIRD: Score completed overs independently
    if (
        ball.isLegalDelivery &&
        ball.deliveryNumber === 6
    ) {
        void processOverScoring(ball);
    }

    return ball;
};


// Start continuous simulation
let simulatorTimer = null;
let simulatorRunning = false;


export const startDemoSimulator = async () => {

    if (simulatorRunning) {
        console.log("Demo simulator is already running");
        return;
    }

    simulatorRunning = true;

    console.log("Demo cricket simulator started");

    // Recover unfinished commentary from previous sessions
    try {
        await recoverPendingCommentary();
    } catch (error) {
        console.error(
            "Unable to recover pending commentary:",
            error.message
        );
    }

    const runNextBall = async () => {

        if (!simulatorRunning) {
            return;
        }

        try {
            await simulateBall();
        } catch (error) {
            console.error("Simulator error:", error);
        }

        if (simulatorRunning) {
            simulatorTimer = setTimeout(
                runNextBall,
                3000
            );
        }
    };

    // Generate the first ball after 3 seconds
    simulatorTimer = setTimeout(
        runNextBall,
        3000
    );
};


export const stopDemoSimulator = () => {

    simulatorRunning = false;

    if (simulatorTimer) {
        clearTimeout(simulatorTimer);
        simulatorTimer = null;
    }

    console.log("Demo simulator stopped");
};




const recoverPendingCommentary = async () => {

    // Recover only the latest 6 pending deliveries for AI
    const MAX_RECOVERY_BALLS = 6;

    const recentPendingBalls = await prisma.ball.findMany({
        where: {
            matchId: "demo",
            commentaryStatus: "PENDING"
        },
        orderBy: {
            seq: "desc"
        },
        take: MAX_RECOVERY_BALLS
    });

    if (recentPendingBalls.length === 0) {
        console.log("No pending commentary to recover.");
        return;
    }

    // Old historical deliveries receive a neutral fallback
    const oldestRecoveredSeq =
        recentPendingBalls[recentPendingBalls.length - 1].seq;

    const historicalResult = await prisma.ball.updateMany({
        where: {
            matchId: "demo",
            commentaryStatus: "PENDING",
            seq: {
                lt: oldestRecoveredSeq
            }
        },
        data: {
            commentary: "Commentary unavailable for this earlier delivery.",
            commentaryStatus: "FAILED"
        }
    });

    console.log(
        `Historical pending records marked as fallback: ${historicalResult.count}`
    );

    // Process recent deliveries in chronological order
    recentPendingBalls.reverse();

    console.log(
        `Recovering ${recentPendingBalls.length} recent commentary records.`
    );

    for (const ball of recentPendingBalls) {
        queueBallForCommentary(ball);
    }
};
