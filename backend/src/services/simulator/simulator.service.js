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

import {
    generateInningsSummary,
    recoverPendingInningsSummaries
} from "../ai/innings-summary.service.js";

import { notifyWicket } from "../push/push.service.js";
import { createSimulatorLeaseManager } from "./lease-manager.js";


// ============================================================
// DEMO PLAYERS
// ============================================================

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


// ============================================================
// CONFIGURATION
// ============================================================

const COMMENTARY_BATCH_SIZE = 3;
const COMMENTARY_FLUSH_DELAY_MS = 6000;

const DEMO_OVERS_PER_INNINGS = 20;
const MAX_WICKETS_PER_INNINGS = 10;

const SIMULATOR_LEASE_MS = 15000;

const SIMULATOR_OWNER =
    `${process.env.HOSTNAME || "krikbuzz"}-${process.pid}-${randomUUID()}`;

const simulationLocks = new Map();


// ============================================================
// COMMENTARY QUEUE STATE
// ============================================================

const pendingCommentaryBalls = [];

let commentaryBatchRunning = false;
let commentaryFlushTimer = null;
let forceCommentaryFlush = false;


// ============================================================
// SIMULATOR LEASE
// ============================================================

const simulatorLease = createSimulatorLeaseManager({
    transaction: (callback) => prisma.$transaction(callback, {
        maxWait: 10000,
        timeout: 10000
    }),
    owner: SIMULATOR_OWNER,
    ttlMs: SIMULATOR_LEASE_MS
});


// Fail safely if the database cannot confirm lease ownership.
const renewSimulatorLease = async () => {
    try {
        return Boolean(await simulatorLease.renew());
    } catch (error) {
        console.error(
            "Unable to renew simulator lease:",
            error.message
        );

        return false;
    }
};


// Release the simulator lease.
const releaseSimulatorLease = async () => {
    try {
        await simulatorLease.release();
    } catch (error) {
        console.warn(
            "Simulator lease release was skipped:",
            error.message
        );
    }
};


// ============================================================
// RANDOM BALL GENERATOR
// ============================================================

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


// ============================================================
// FALLBACK COMMENTARY
// ============================================================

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

    if (
        ball.extraType === "BYE" ||
        ball.extraType === "LEG_BYE" ||
        ball.extraType === "PENALTY"
    ) {
        return `${ball.extraType.replace("_", " ").toLowerCase()} adds ${ball.extras} extra run(s).`;
    }

    if (ball.totalRuns === 0) {
        return `${ball.bowler} bowls a dot ball to ${ball.batter}.`;
    }

    return `${ball.batter} scores ${ball.runsOffBat} run(s) from the delivery.`;
};


// ============================================================
// PROCESS ONE COMMENTARY BATCH
// ============================================================

const processCommentaryBatch = async (balls) => {

    if (!Array.isArray(balls) || balls.length === 0) {
        return;
    }

    let commentaryMap = null;

    // Attempt AI commentary generation.
    try {

        const configuredBudget = Number.parseInt(
            process.env.COMMENTARY_DAILY_AI_BUDGET || "90",
            10
        );

        const dailyBudget =
            Number.isFinite(configuredBudget) && configuredBudget > 0
                ? configuredBudget
                : 90;

        const allowed = await consumeAiDailyBudget(
            "commentary",
            dailyBudget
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


    // Save commentary independently for every ball.
    for (const ball of balls) {

        const aiCommentary = commentaryMap?.get(ball.seq);

        const commentary =
            aiCommentary || generateFallbackCommentary(ball);

        const commentaryStatus = aiCommentary
            ? "GENERATED"
            : "FAILED";

        try {

            const updatedBall = await prisma.ball.update({
                where: {
                    id: ball.id
                },

                data: {
                    commentary,
                    commentaryStatus
                }
            });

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


// ============================================================
// COMMENTARY FLUSH SCHEDULER
// ============================================================

const scheduleCommentaryFlush = () => {

    if (commentaryFlushTimer) {
        return;
    }

    commentaryFlushTimer = setTimeout(() => {

        commentaryFlushTimer = null;

        void processCommentaryQueue(true);

    }, COMMENTARY_FLUSH_DELAY_MS);
};


// ============================================================
// PROCESS COMMENTARY QUEUE
// ============================================================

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
            (
                forceCommentaryFlush &&
                pendingCommentaryBalls.length > 0
            )
        ) {

            const batchSize = Math.min(
                COMMENTARY_BATCH_SIZE,
                pendingCommentaryBalls.length
            );

            const batch = pendingCommentaryBalls.splice(
                0,
                batchSize
            );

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


// ============================================================
// ADD BALL TO COMMENTARY QUEUE
// ============================================================

const queueBallForCommentary = (ball) => {

    if (!ball) {
        return;
    }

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


// ============================================================
// SCORE COMPLETED OVER
// ============================================================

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

        console.error(
            "Over scoring failed:",
            error
        );
    }
};


// ============================================================
// SIMULATE ONE BALL
// ============================================================

const simulateBallUnlocked = async (matchId = "demo") => {

    const result = await prisma.$transaction(
        async (tx) => {

            // PostgreSQL advisory transaction lock.
            // Return an integer to Prisma rather than PostgreSQL void.
            await tx.$queryRaw`
                WITH advisory_lock AS MATERIALIZED (
                    SELECT pg_advisory_xact_lock(
                        hashtext(${`${matchId}:simulator`})
                    )
                )
                SELECT 1 AS acquired
                FROM advisory_lock
            `;


            // Fetch match.
            const match = await tx.match.findUnique({
                where: {
                    id: matchId
                }
            });

            if (!match || match.status !== "LIVE") {
                return {
                    ball: null,
                    endedInnings: null
                };
            }


            const inningsNumber = match.currentInnings;

            const battingPlayers =
                inningsNumber % 2 === 1
                    ? batters
                    : bowlers;

            const bowlingPlayers =
                inningsNumber % 2 === 1
                    ? bowlers
                    : batters;


            // Calculate current innings statistics.
            const [
                legalBalls,
                wickets,
                latestBall
            ] = await Promise.all([

                tx.ball.count({
                    where: {
                        matchId,
                        inningsNumber,
                        isLegalDelivery: true
                    }
                }),

                tx.ball.count({
                    where: {
                        matchId,
                        inningsNumber,
                        isWicket: true
                    }
                }),

                tx.ball.findFirst({
                    where: {
                        matchId
                    },
                    orderBy: {
                        seq: "desc"
                    },
                    select: {
                        seq: true
                    }
                })
            ]);


            // Finish current innings.
            const finishInnings = async () => {

                await tx.inningsSummary.upsert({
                    where: {
                        matchId_inningsNumber: {
                            matchId,
                            inningsNumber
                        }
                    },

                    create: {
                        matchId,
                        inningsNumber,
                        summary: "Summary is being prepared.",
                        highlights: [],
                        status: "PENDING"
                    },

                    update: {}
                });


                await tx.match.update({
                    where: {
                        id: matchId
                    },

                    data: {
                        currentInnings: {
                            increment: 1
                        },
                        status: "LIVE"
                    }
                });

                return inningsNumber;
            };


            // Check whether innings has already ended.
            if (
                legalBalls >= DEMO_OVERS_PER_INNINGS * 6 ||
                wickets >= MAX_WICKETS_PER_INNINGS
            ) {

                return {
                    ball: null,
                    endedInnings: await finishInnings()
                };
            }


            // Generate delivery outcome.
            const outcome = generateRandomBall();

            const isWide = outcome === "WIDE";
            const isWicket = outcome === "WICKET";

            const runsOffBat =
                typeof outcome === "number"
                    ? outcome
                    : 0;

            const extras = isWide ? 1 : 0;

            const extraType = isWide
                ? "WIDE"
                : null;

            const isLegalDelivery = !isWide;


            // Calculate over and ball number.
            const overNumber =
                Math.floor(legalBalls / 6) + 1;

            const deliveryNumber =
                (legalBalls % 6) + 1;


            // Create ball record.
            const ball = await tx.ball.create({

                data: {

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

                    dismissedPlayer: isWicket
                        ? battingPlayers[0]
                        : null,

                    wicketType: isWicket
                        ? "BOWLED"
                        : null
                }
            });


            // Calculate updated innings state.
            const nextLegalBalls =
                legalBalls + Number(isLegalDelivery);

            const nextWickets =
                wickets + Number(isWicket);


            // Check whether this delivery completed the innings.
            const endedInnings =
                nextLegalBalls >= DEMO_OVERS_PER_INNINGS * 6 ||
                nextWickets >= MAX_WICKETS_PER_INNINGS
                    ? await finishInnings()
                    : null;


            return {
                ball,
                endedInnings
            };

        },
        {
            maxWait: 10000,
            timeout: 15000
        }
    );


    const {
        ball,
        endedInnings
    } = result;


    // Generate innings summary outside the transaction.
    if (endedInnings !== null) {

        void generateInningsSummary(
            matchId,
            endedInnings
        ).catch((error) => {

            console.error(
                "Innings summary failed:",
                error.message
            );
        });
    }


    if (!ball) {
        return null;
    }


    // FIRST: Broadcast ball immediately.
    broadcastBall(ball);


    // Send wicket notification independently.
    if (ball.isWicket) {

        void notifyWicket(ball).catch((error) => {

            console.error(
                "Wicket notification failed:",
                error.message
            );
        });
    }


    // IMPORTANT:
    // Use ball.overNumber and ball.deliveryNumber.
    // The original local variables were scoped inside the transaction.
    console.log(
        `Ball ${ball.seq}: ${ball.totalRuns} runs | ${ball.overNumber}.${ball.deliveryNumber}`
    );


    // SECOND: Queue commentary without blocking live delivery.
    queueBallForCommentary(ball);


    // THIRD: Score completed overs independently.
    if (
        ball.isLegalDelivery &&
        ball.deliveryNumber === 6
    ) {

        void processOverScoring(ball);
    }


    return ball;
};


// ============================================================
// SERIALIZE SIMULATOR REQUESTS PER MATCH
// ============================================================

export const simulateBall = async (matchId = "demo") => {

    const previous =
        simulationLocks.get(matchId) || Promise.resolve();

    const current = previous
        .catch(() => {})
        .then(() => simulateBallUnlocked(matchId));

    simulationLocks.set(matchId, current);

    try {

        return await current;

    } finally {

        if (simulationLocks.get(matchId) === current) {
            simulationLocks.delete(matchId);
        }
    }
};


// ============================================================
// CONTINUOUS SIMULATOR
// ============================================================

let simulatorTimer = null;
let simulatorRunning = false;


// ============================================================
// START DEMO SIMULATOR
// ============================================================

export const startDemoSimulator = async () => {

    if (simulatorRunning) {

        console.log(
            "Demo simulator is already running"
        );

        return;
    }


    // Create demo match if it does not exist.
    await prisma.match.upsert({

        where: {
            id: "demo"
        },

        update: {
            status: "LIVE"
        },

        create: {

            id: "demo",

            teamA: "India",

            teamB: "Australia",

            status: "LIVE",

            currentInnings: 1
        }
    });


    simulatorRunning = true;

    console.log(
        "Demo cricket simulator started"
    );


    // Attempt to acquire simulator lease.
    const isLeader = await renewSimulatorLease();


    // Recover unfinished AI work only after acquiring the lease.
    if (isLeader) {

        try {

            await recoverPendingCommentary();

            await recoverPendingInningsSummaries("demo");

        } catch (error) {

            console.error(
                "Unable to recover pending AI work:",
                error.message
            );
        }
    }


    // Run next ball.
    const runNextBall = async () => {

        if (!simulatorRunning) {
            return;
        }

        try {

            const ownsLease = await renewSimulatorLease();

            if (ownsLease) {
                await simulateBall("demo");
            }

        } catch (error) {

            console.error(
                "Simulator error:",
                error
            );
        }


        // Schedule the next delivery.
        if (simulatorRunning) {

            simulatorTimer = setTimeout(
                runNextBall,
                3000
            );
        }
    };


    // Generate first ball after 3 seconds.
    simulatorTimer = setTimeout(
        runNextBall,
        3000
    );
};


// ============================================================
// STOP DEMO SIMULATOR
// ============================================================

export const stopDemoSimulator = () => {

    simulatorRunning = false;

    if (simulatorTimer) {

        clearTimeout(simulatorTimer);

        simulatorTimer = null;
    }

    void releaseSimulatorLease();

    console.log(
        "Demo simulator stopped"
    );
};


// ============================================================
// RECOVER PENDING COMMENTARY
// ============================================================

const recoverPendingCommentary = async () => {

    const matchId = "demo";

    const MAX_RECOVERY_BALLS = 6;


    // Get latest pending commentary records.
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

        console.log(
            "No pending commentary to recover."
        );

        return;
    }


    // Older historical records receive fallback commentary.
    const oldestRecoveredSeq =
        recentPendingBalls[recentPendingBalls.length - 1].seq;


    const historicalResult = await prisma.ball.updateMany({

        where: {

            matchId,

            commentaryStatus: "PENDING",

            seq: {
                lt: oldestRecoveredSeq
            }
        },

        data: {

            commentary:
                "Commentary unavailable for this earlier delivery.",

            commentaryStatus: "FAILED"
        }
    });


    console.log(
        `Historical pending records marked as fallback: ${historicalResult.count}`
    );


    // Process latest deliveries in chronological order.
    recentPendingBalls.reverse();


    console.log(
        `Recovering ${recentPendingBalls.length} recent commentary records.`
    );


    for (const ball of recentPendingBalls) {

        queueBallForCommentary(ball);
    }
};