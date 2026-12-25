import { prisma } from "../../config/prisma.js"
import { buildLeaderboard } from "./prediction.rules.js";

export const getMatchLeaderboard = async (matchId) => {

    // 1. Fetch all predictions for this match
    const predictions = await prisma.prediction.findMany({
        where: {
            matchId,
            scoredAt: {
                not: null,
            }
        },

        select: {
            userId: true,
            points: true,
            user: {
                select: {
                    name: true
                }
            }
        }
    })

    return buildLeaderboard(predictions)

}
