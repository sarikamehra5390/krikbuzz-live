import { z } from "zod"

import {
    askMatchQuestion,
    AskMatchServiceError,
} from "../services/ai/ask.service.js"

// Validate Ask Match request 
const askSchema = z.object({
    question: z.string()
    .trim()
    .min(3, "Question must contains 3 characters")
    .max(500, "Question cannot exceed 500 characters")
})

// Handle Ask match requests 
export const askMatch = async (req, res, next) => {

    try {

        // validate the request body
        const validation = askSchema.safeParse(req.body)

        if(!validation.success){
            return res.status(400).json({
                message: "Invalid question",
                errors: validation.error.issues
            })
        }

        const { question } = validation.data

        //2. GET match ID from URL
        const matchId = req.params.id

        console.log("ASK MATCH DEBUG:", {
            params: req.params,
            matchId: req.params.id,
            question
        });
        
        if (!matchId) {
    return res.status(400).json({
        message: "Match ID is required"
    });
}
        //3. Ask the AI service
        const result = await askMatchQuestion({
            matchId,
            question,
        })

        //4. Return the answer

        return res.status(200).json({
            answer: result.answer
        })
    }
    catch(error) {
        // Match not found

        if(error.statusCode === 404){
            return res.status(404).json({
                message: "Match not found"
            })
        }

        //AI service errors

        if(error instanceof AskMatchServiceError){
            return res.status(error.statusCode).json({
                message: error.message
            })
        }

        next(error)
    }
}
