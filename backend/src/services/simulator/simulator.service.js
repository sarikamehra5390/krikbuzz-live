
import { prisma } from "../../config/prisma.js";
import { broadcastBall } from "../websocket/websocket.service.js";

import { scoreCompletedOver } from "../prediction/prediction.service.js";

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


// Generate and save one ball
export const simulateBall = async () => {

    const match = await prisma.match.findUnique({
        where: { id: "demo" }
    });

    if (!match || match.status !== "LIVE") {
        return null;
    }

    // Get latest sequence number
    const latestBall = await prisma.ball.findFirst({
        where: { matchId: "demo" },
        orderBy: { seq: "desc" }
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

    // Score predictions after the sixth legal delivery
if (ball.isLegalDelivery && ball.deliveryNumber === 6) {

    const scoringResult = await scoreCompletedOver({
        matchId: ball.matchId,
        inningsNumber: ball.inningsNumber,
        overNumber: ball.overNumber
    });

    console.log("Over scoring result:", scoringResult);
}

    // Broadcast only after successful database persistence
broadcastBall(ball);

    console.log(
        `Ball ${ball.seq}: ${ball.totalRuns} runs | ${overNumber}.${deliveryNumber}`
    );

    return ball;
};


// Start continuous simulation
let simulatorTimer = null;
let simulatorRunning = false;

export const startDemoSimulator = () => {

    if (simulatorRunning) {
        console.log("Demo simulator is already running");
        return;
    }

    simulatorRunning = true;

    console.log("Demo cricket simulator started");

    const runNextBall = async () => {
        if (!simulatorRunning) return;

        try {
            await simulateBall();
        } catch (error) {
            console.error("Simulator error:", error);
        }

        if (simulatorRunning) {
            simulatorTimer = setTimeout(runNextBall, 3000);
        }
    };

    // Generate first ball after 3 seconds
    simulatorTimer = setTimeout(runNextBall, 3000);
};

export const stopDemoSimulator = () => {
    simulatorRunning = false;

    if (simulatorTimer) {
        clearTimeout(simulatorTimer);
        simulatorTimer = null;
    }

    console.log("Demo simulator stopped");
};
