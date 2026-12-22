
import { prisma } from "../config/prisma.js"

// GET /api/matches
export const getAllMatches = async (req , res, next) => {
    try {
        const matches = await prisma.match.findMany({
            orderBy: {
                createdAt: "desc"
            }
        })

        return res.status(200).json({
            matches
        })
    } catch (error) {
        next(error)
    }
}

//GET /api/matches/:id/balls?since=seq

export const getMatchBalls = async (req, res, next) => {
    try {
        const { id } = req.params
        const since = req.query.since ?? "0"

        // validate sequence number
        if(
             !/^\d+$/.test(String(since)) ||
            !Number.isSafeInteger(Number(since))
        ){
            return res.status(400).json({
                message: "Invalid sequence number"
            })
        }

        const lastSequence = Number(since)

        // check whether match exists
        const match = await prisma.match.findUnique({
            where: {id},
            select: {id : true}
        })

        if(!match){
            return res.status(404).json({
                message: "Match not found"
            })
        }

        // fetch all balls after the supplied sequence
        const balls = await prisma.ball.findMany({
            where: {
                matchId: id,
                seq: {
                    gt: lastSequence
                }
            },
            orderBy: {
                seq: "asc"
            }
        })

        return res.status(200).json({
            balls
        })
    } catch (error) {
        next(error)  
    }
}