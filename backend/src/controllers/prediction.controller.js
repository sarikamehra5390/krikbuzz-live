
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { nextPredictionOver } from "../services/prediction/prediction.rules.js";

const predictionSchema = z.object({
    innings: z.number().int().positive(),
    over: z.number().int().positive(),
    bucket: z.enum(["0-5", "6-10", "11+"])
});

// POST /api/matches/:id/predictions
export const submitPrediction = async (req, res, next) => {
    try {
        // 1. Validate incoming data
        const validation = predictionSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: "Invalid prediction details",
                errors: validation.error.issues
            });
        }

        const { innings, over, bucket } = validation.data;
        const matchId = req.params.id;
        const userId = req.user.id;

        // Share the simulator's transaction lock so a prediction either commits
        // before the first ball of an over or observes that the over has started.
        const result = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`
                WITH advisory_lock AS MATERIALIZED (
                    SELECT pg_advisory_xact_lock(hashtext(${`match-delivery-write:${matchId}`}))
                )
                SELECT 1 AS acquired FROM advisory_lock
            `;
            const match = await tx.match.findUnique({ where: { id: matchId } });
            if (!match) return { error: "missing" };
            if (match.status !== "LIVE") return { error: "not-live" };
            if (innings !== match.currentInnings) return { error: "innings" };
            const latestBall = await tx.ball.findFirst({
                where: { matchId, inningsNumber: innings },
                orderBy: { seq: "desc" },
                select: { overNumber: true }
            });
            const expectedOver = nextPredictionOver(latestBall);
            if (over !== expectedOver) return { error: "over", expectedOver };
            const prediction = await tx.prediction.create({
                data: { userId, matchId, inningsNumber: innings, overNumber: over, bucket }
            });
            return { prediction };
        });

        if (result.error === "missing") return res.status(404).json({ message: "Match not found" });
        if (result.error === "not-live") return res.status(400).json({ message: "Predictions are only allowed for live matches" });
        if (result.error === "innings") return res.status(400).json({ message: "Invalid innings" });
        if (result.error === "over") return res.status(400).json({ message: "Predictions are closed or this is not the next over", expectedOver: result.expectedOver });

        return res.status(201).json({
            message: "Prediction submitted successfully",
            token: undefined,
            user: undefined,
            prediction: result.prediction
        });

    } catch (error) {
        // Handle duplicate prediction
        if (error.code === "P2002") {
            return res.status(409).json({
                message: "You have already predicted for this over"
            });
        }

        next(error);
    }
};
