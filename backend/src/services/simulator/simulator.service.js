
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
import { consumeAiDailyBudget } from "../ai/usage.service.js";
import { randomUUID } from "node:crypto";
import { generateInningsSummary, recoverPendingInningsSummaries } from "../ai/innings-summary.service.js";
import { notifyWicket } from "../push/push.service.js";
import { createSimulatorLeaseManager } from "./lease-manager.js";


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

const simulationLocks = new Map();

// Commentary queue
const pendingCommentaryBalls = [];

let commentaryBatchRunning = false;
let commentaryFlushTimer = null;
let forceCommentaryFlush = false;

const COMMENTARY_FLUSH_DELAY_MS = 6000;
const DEMO_OVERS_PER_INNINGS = 20;
const MAX_WICKETS_PER_INNINGS = 10;
const SIMULATOR_OWNER = `${process.env.HOSTNAME || "krikbuzz"}-${process.pid}-${randomUUID()}`;
const SIMULATOR_LEASE_MS = 15000;
const simulatorLease = createSimulatorLeaseManager({ transaction: (callback) => prisma.$transaction(callback), owner: SIMULATOR_OWNER, ttlMs: SIMULATOR_LEASE_MS });
const renewSimulatorLease = () => simulatorLease.renew();
const releaseSimulatorLease = async () => {
    try { await simulatorLease.release(); }
    catch (error) { console.error("Unable to release simulator lease:", error.message); }
};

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

    if (ball.extraType === "NO_BALL") {
        return `A no-ball from ${ball.bowler} adds ${ball.totalRuns} run(s).`;
    }

    if (ball.extraType === "BYE" || ball.extraType === "LEG_BYE" || ball.extraType === "PENALTY") {
        return `${ball.extraType.replace("_", " ").toLowerCase()} adds ${ball.extras} extra run(s).`;
    }

    if (ball.totalRuns === 0) {
        return `${ball.bowler} bowls a dot ball to ${ball.batter}.`;
    }

    return `${ball.batter} scores ${ball.runsOffBat} run(s) from the delivery.`;
};


// Generate, save and broadcast commentary for one batch
const processCommentaryBatch = async (balls) => {

    let commentaryMap = null;

    // 1. Attempt AI commentary generation
    try {

        const allowed = await consumeAiDailyBudget(
            "commentary",
            process.env.COMMENTARY_DAILY_AI_BUDGET || 90
        );
        if (!allowed) {
            throw new Error(
                "Commentary API request budget exhausted."
            );
        }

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
const simulateBallUnlocked = async (matchId = "demo") => {
    const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`match:${matchId}:simulator`}))`;
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match || match.status !== "LIVE") return { ball: null, endedInnings: null };

        const inningsNumber = match.currentInnings;
        const battingPlayers = inningsNumber % 2 === 1 ? batters : bowlers;
        const bowlingPlayers = inningsNumber % 2 === 1 ? bowlers : batters;
        const [legalBalls, wickets, latestBall] = await Promise.all([
            tx.ball.count({ where: { matchId, inningsNumber, isLegalDelivery: true } }),
            tx.ball.count({ where: { matchId, inningsNumber, isWicket: true } }),
            tx.ball.findFirst({ where: { matchId }, orderBy: { seq: "desc" }, select: { seq: true } })
        ]);
        const finishInnings = async () => {
            await tx.inningsSummary.upsert({
                where: { matchId_inningsNumber: { matchId, inningsNumber } },
                create: { matchId, inningsNumber, summary: "Summary is being prepared.", highlights: [], status: "PENDING" },
                update: {}
            });
            await tx.match.update({ where: { id: matchId }, data: { currentInnings: { increment: 1 }, status: "LIVE" } });
            return inningsNumber;
        };

        if (legalBalls >= DEMO_OVERS_PER_INNINGS * 6 || wickets >= MAX_WICKETS_PER_INNINGS) {
            return { ball: null, endedInnings: await finishInnings() };
        }

        const outcome = generateRandomBall();
        const isWide = outcome === "WIDE";
        const isWicket = outcome === "WICKET";
        const runsOffBat = typeof outcome === "number" ? outcome : 0;
        const extras = isWide ? 1 : 0;
        const extraType = isWide ? "WIDE" : null;
        const isLegalDelivery = !isWide;
        const overNumber = Math.floor(legalBalls / 6) + 1;
        const deliveryNumber = (legalBalls % 6) + 1;
        const ball = await tx.ball.create({ data: {
            matchId,
            seq: (latestBall?.seq ?? 0) + 1,
            inningsNumber,
            overNumber,
            deliveryNumber,
            batter: battingPlayers[0],
            bowler: bowlingPlayers[0],
            runsOffBat,
            extras,
            totalRuns: runsOffBat + extras,
            extraType,
            isLegalDelivery,
            isWicket,
            dismissedPlayer: isWicket ? battingPlayers[0] : null,
            wicketType: isWicket ? "BOWLED" : null
        } });
        const nextLegalBalls = legalBalls + Number(isLegalDelivery);
        const nextWickets = wickets + Number(isWicket);
        const endedInnings = nextLegalBalls >= DEMO_OVERS_PER_INNINGS * 6 || nextWickets >= MAX_WICKETS_PER_INNINGS
            ? await finishInnings()
            : null;
        return { ball, endedInnings };
    });

    const { ball, endedInnings } = result;
    if (endedInnings !== null) {
        void generateInningsSummary(matchId, endedInnings).catch((error) => console.error("Innings summary failed:", error.message));
    }
    if (!ball) return null;

    // FIRST: Broadcast the ball immediately
    broadcastBall(ball);
    if (ball.isWicket) void notifyWicket(ball).catch((error) => console.error("Wicket notification failed:", error.message));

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


// Serialize local simulator/admin requests per match. The database's unique
// (matchId, seq) constraint remains the cross-instance safety net.
export const simulateBall = async (matchId = "demo") => {
    const previous = simulationLocks.get(matchId) || Promise.resolve();
    const current = previous.catch(() => {}).then(() => simulateBallUnlocked(matchId));
    simulationLocks.set(matchId, current);
    try {
        return await current;
    } finally {
        if (simulationLocks.get(matchId) === current) simulationLocks.delete(matchId);
    }
};

// Start continuous simulation
let simulatorTimer = null;
let simulatorRunning = false;


export const startDemoSimulator = async () => {

    if (simulatorRunning) {
        console.log("Demo simulator is already running");
        return;
    }

    await prisma.match.upsert({
        where: { id: "demo" },
        update: { status: "LIVE" },
        create: {
            id: "demo",
            teamA: "India",
            teamB: "Australia",
            status: "LIVE",
            currentInnings: 1
        }
    });

    simulatorRunning = true;

    console.log("Demo cricket simulator started");

    const isLeader = await renewSimulatorLease();

    // Recover unfinished commentary from previous sessions
    if (isLeader) {
        try {
            await recoverPendingCommentary();
            await recoverPendingInningsSummaries("demo");
        } catch (error) {
            console.error("Unable to recover pending AI work:", error.message);
        }
    }

    const runNextBall = async () => {

        if (!simulatorRunning) {
            return;
        }

        try {
            if (await renewSimulatorLease()) await simulateBall("demo");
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

    void releaseSimulatorLease();

    console.log("Demo simulator stopped");
};




const recoverPendingCommentary = async () => {

    const matchId = "demo";

    // Recover only the latest 6 pending deliveries for AI
    const MAX_RECOVERY_BALLS = 6;

    const recentPendingBalls = await prisma.ball.findMany({
        where: {
            matchId,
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
