
import { prisma } from "../config/prisma.js"
import { simulateBall } from "../services/simulator/simulator.service.js";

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

// POST /api/matches/:id/simulate (ADMIN only at the route boundary)
export const simulateMatchDelivery = async (req, res, next) => {
    try {
        const match = await prisma.match.findUnique({
            where: { id: req.params.id },
            select: { id: true, status: true }
        });
        if (!match) return res.status(404).json({ message: "Match not found" });
        if (match.status !== "LIVE") return res.status(409).json({ message: "Simulation requires a live match" });
        const ball = await simulateBall(match.id);
        if (!ball) return res.status(409).json({ message: "Simulation is unavailable for this match" });
        return res.status(201).json({ message: "Delivery simulated successfully", ball });
    } catch (error) { next(error); }
};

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

// GET /api/matches/:id/summaries
export const getInningsSummaries = async (req, res, next) => {
    try {
        const matchId = req.params.id;
        const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
        if (!match) return res.status(404).json({ message: "Match not found" });
        const summaries = await prisma.inningsSummary.findMany({
            where: { matchId },
            orderBy: { inningsNumber: "desc" },
            take: 6
        });
        return res.status(200).json({ matchId, summaries });
    } catch (error) { next(error); }
};
