import { prisma } from "../config/prisma.js"
import { getMatchLeaderboard } from "../services/prediction/leaderboard.service.js"

export const getLeaderboard = async (req, res, next) => {
    try {
        // 1. GET match id from url
        const matchId  = req.params.id

        //2. check whether match exists
        const match = await prisma.match.findUnique({
            where: {
                id: matchId,
            }
        })

        if(!match){
            return res.status(404).json({
                message: "Match not found"
            })
        }

        //3. get leaderboard
        const leaderboard = await getMatchLeaderboard(matchId)

        //4. send message
        return res.status(200).json({
            message: "Leaderboard fetched successfully",
            matchId,
            leaderboard,
        })

    }catch(error){
        next(error)
    }
}