
import { prisma } from "../../config/prisma.js";

// Scoring configuration
const POINTS_FOR_CORRECT_PREDICTION = 10;
const POINTS_FOR_ADJACENT_PREDICTION = 3;
const LEGAL_BALLS_PER_OVER = 6;

// Determine actual bucket based on total runs
const getRunsBucket = (totalRuns) => {
    if (totalRuns <= 5) {
        return "0-5";
    }

    if (totalRuns <= 10) {
        return "6-10";
    }

    return "11+";
};

// Calculate prediction points
const calculatePoints = (predictedBucket, actualBucket) => {

    if (predictedBucket === actualBucket) {
        return POINTS_FOR_CORRECT_PREDICTION;
    }

    const adjacentBuckets = {
        "0-5": ["6-10"],
        "6-10": ["0-5", "11+"],
        "11+": ["6-10"]
    };

    if (adjacentBuckets[predictedBucket]?.includes(actualBucket)) {
        return POINTS_FOR_ADJACENT_PREDICTION;
    }

    return 0;
};

// Score a completed over
export const scoreCompletedOver = async ({
    matchId,
    inningsNumber,
    overNumber
}) => {

    return await prisma.$transaction(async (tx) => {

        // 1. Count legal deliveries
        const legalBalls = await tx.ball.count({
            where: {
                matchId,
                inningsNumber,
                overNumber,
                isLegalDelivery: true
            }
        });

        // 2. Check whether over is completed
        if (legalBalls < LEGAL_BALLS_PER_OVER) {
            return {
                scored: false,
                message: "Over is not completed yet"
            };
        }

        // 3. Calculate total runs
        const result = await tx.ball.aggregate({
            where: {
                matchId,
                inningsNumber,
                overNumber
            },
            _sum: {
                totalRuns: true
            }
        });

        const totalRuns = result._sum.totalRuns ?? 0;

        // 4. Determine actual bucket
        const actualBucket = getRunsBucket(totalRuns);

        // 5. Find unscored predictions
        const predictions = await tx.prediction.findMany({
            where: {
                matchId,
                inningsNumber,
                overNumber,
                scoredAt: null
            }
        });

        // 6. Calculate and award points
        let correctPredictions = 0;
        let scoredPredictions = 0;

        for (const prediction of predictions) {

            const points = calculatePoints(
                prediction.bucket,
                actualBucket
            );

            const updated = await tx.prediction.updateMany({
                where: {
                    id: prediction.id,
                    scoredAt: null
                },
                data: {
                    points,
                    scoredAt: new Date()
                }
            });

            if (updated.count === 1) {
                scoredPredictions++;

                if (points === POINTS_FOR_CORRECT_PREDICTION) {
                    correctPredictions++;
                }
            }
        }

        // 7. Return scoring result
        return {
            scored: true,
            matchId,
            inningsNumber,
            overNumber,
            totalRuns,
            actualBucket,
            scoredPredictions,
            correctPredictions
        };
    });
};
