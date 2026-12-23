import { z } from "zod"
import { prisma } from "../config/prisma.js"

const predictionSchema = z.object({
    innings: z.number().int().positive(),
    over: z.number().int().positive(),
    bucket: z.enum(["0.5", "0.6", "11+"])
})

// POST /api/matches/:id/predictions
export const submitPrediction = async (req, res, next) => {
    try{
        // 1. Validate request body
        const validation = predictionSchema.safeParse(req.body)

        if(!validation.success) {
            return res.status(400).json({
                message: "Invalid prediction details",
                errors: validation.error.issues
            })
        }

        const { innings, over, bucket } = validation.data
        const { id: matchId } = req.params
        const userId = req.user.id

        //2. Check whether match exists 
        const match = await prisma.match.findUnique({
            where: { id: matchId }
        })

        if(!match){
            return res.status(404).json({
                message: "Match not found"
            })
        }

        if(match.status != "LIVE"){
            return res.status(400).json({
                message: "Prediction are only allowed for live matches"
            })
        }

        // 3. check current innings
        if(innings != match.currentInnings){
            return res.status(400).json({
                message: "Invalid innings"
            })
        }

        // 4. find lastest ball in the current innings
        const latestBall = await prisma.ball.findFirst({
            where: {
                matchId,
                inningsNumber: innings
            },
            orderBy: {
                seq: "desc"
            },
            select: {
                overNumber: true
            }
        })

        //5. Determine the next over accepting prediction

        const expectedOver = latestBall ? latestBall.overNumber + 1: 1

        if(over !== expectedOver) {
            return res.status(400).json({
                message: "Prediction are closed or this is not the next over",
                expectedOver
            })
        }

        //6. save prediction
        const prediction = await prisma.prediction.create({
            data: {
                userId,
                matchId,
                inningsNumber: innings,
                overNumber: over,
                bucket
            }
        })

        return res.status(201).json({
            message: "Prediction submitted successfully",
            prediction
        })
    }
        catch(error){
           
            // prevent duplicate predictions
            if(error.code == "P2002"){
                return res.status(409).json({
                    message: "You have already predicted for this over"
                })
            }

            next(error)
        }
    
}