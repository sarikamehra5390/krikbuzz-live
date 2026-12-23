
import { prisma } from "../../config/prisma.js";

// Scoring configuration
const POINTS_FOR_CORRECT_PREDICTION = 10;
const LEGAL_BALLS_PER_OVER = 6;

// Determine the actual bucket based on total runs
const getRunsBucket = (totalRuns) => {
    if (totalRuns <= 5) {
        return "0.5";
    }

    if (totalRuns <= 10) {
        return "0.6";
    }

    return "11+";
};

// Score a completed over
export const scoreCompletedOver = async ({
    matchId,
    inningsNumber,
    overNumber
}) => {

    return await prisma.$transaction(async (tx) => {

        // 1. Count legal deliveries in this over
        const legalBalls = await tx.ball.count({
            where: {
                matchId,
                inningsNumber,
                overNumber,
                isLegalDelivery: true
            }
        });

        // 2. Check whether the over is completed
        if (legalBalls < LEGAL_BALLS_PER_OVER) {
            return {
                scored: false,
                message: "Over is not completed yet"
            };
        }

        // 3. Calculate total runs in this over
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

        // 4. Determine actual runs bucket
        const actualBucket = getRunsBucket(totalRuns);

        // 5. Find all unscored predictions
        const predictions = await tx.prediction.findMany({
            where: {
                matchId,
                inningsNumber,
                overNumber,
                scoredAt: null
            }
        });

        // 6. Compare predictions and award points
        let correctPredictions = 0;
        let scoredPredictions = 0;

        for (const prediction of predictions) {

            const isCorrect = prediction.bucket === actualBucket;

            const points = isCorrect
                ? POINTS_FOR_CORRECT_PREDICTION
                : 0;

            // Conditional update prevents duplicate scoring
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

                if (isCorrect) {
                    correctPredictions++;
                }
            }
        }

        // 7. Return scoring information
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
