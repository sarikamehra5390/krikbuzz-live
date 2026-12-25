
import { consumeAiDailyBudget } from "./usage.service.js";

const MODERATION_API_URL ="https://api.openai.com/v1/moderations"
const MODERATION_MODEL = "omni-moderation-latest"
const REQUEST_TIMEOUT_MS = 10000

// custom error for moderation service failure 
export class ModerationServiceError extends Error {
    constructor(message){
        super(message)
        this.name = "ModerationServiceError"
        this.statusCode = 503
    }
}

// Moderation a fan chat message using OpenAI
export const moderateMessage = async(text, { fetchImpl = fetch, consumeBudget = consumeAiDailyBudget } = {}) => {

    const apiKey = process.env.OPENAI_API_KEY

    // check API key configuration
    if(!apiKey) {
        throw new ModerationServiceError(
            "AI moderation is not configured"
        )
    }

    try {
        const budgetAvailable = await consumeBudget(
            "moderation",
            process.env.MODERATION_DAILY_AI_BUDGET || 10000
        );
        if (!budgetAvailable) {
            throw new ModerationServiceError("Chat moderation daily request limit reached.");
        }
    } catch (error) {
        if (error instanceof ModerationServiceError) throw error;
        throw new ModerationServiceError("Chat moderation is temporarily unavailable.");
    }

    // create timeout controller
    const controller = new AbortController()

    const timeout = setTimeout(() => {
        controller.abort()
    }, REQUEST_TIMEOUT_MS)

    try {

        // send moderation request 
        const response = await fetchImpl(MODERATION_API_URL, {
            method: "POST",

            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },

            body: JSON.stringify({
                model: MODERATION_MODEL,
                input: text
            }),

            signal: controller.signal
        })

        const data = await response.json().catch(() => null)

        //Handle API errors
        if(!response.ok){
            console.error(
                "OpenAI moderation API error:",
                response.status,
                data?.error?.message || "Unknown API error"
            )

            throw new ModerationServiceError(
                "AI moderation service is temporarily unavailable."
            )
        }

        // Get moderation result 
        const result = data?.results?.[0]

        if(!result || typeof result.flagged !== "boolean"){
            throw new ModerationServiceError(
                "Invalid response from AI moderation service"
            )
        }

        // Extract flagged categories
        const flaggedCategories = Object.entries(
            result.categories || {}
        )

        .filter(([, flagged]) => flagged == true)
        .map(([category]) => category)

        return {
            flagged: result.flagged,
            flaggedCategories
        }
    }catch (error) {

         if(error instanceof ModerationServiceError){
            throw error
         }

         if(error.name === "AbortError"){
            throw new ModerationServiceError(
                "AI moderation request timed out."
            )
         }

         console.error("Moderation service error:", error.message)

         throw new ModerationServiceError(
             "Unable to verify the chat message."
         )
    }finally {
        clearTimeout(timeout)
    }
}
