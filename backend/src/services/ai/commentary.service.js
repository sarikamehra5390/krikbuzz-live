
const GROQ_API_URL =
    "https://api.groq.com/openai/v1/chat/completions";

const GROQ_MODEL =
    process.env.GROQ_MODEL || "openai/gpt-oss-20b";

const REQUEST_TIMEOUT_MS = 12000;

export class CommentaryServiceError extends Error {
    constructor(message, statusCode = 503) {
        super(message);
        this.name = "CommentaryServiceError";
        this.statusCode = statusCode;
    }
}

// Convert actual database ball data into a safe prompt payload
const prepareBallData = (ball) => ({
    seq: ball.seq,
    batter: ball.batter,
    bowler: ball.bowler,
    innings: ball.inningsNumber,
    over: ball.overNumber,
    delivery: ball.deliveryNumber,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    dismissedPlayer: ball.dismissedPlayer,
    wicketType: ball.wicketType
});

// Clean one commentary line
const cleanCommentary = (commentary) => {
    if (typeof commentary !== "string") {
        return null;
    }

    const cleaned = commentary
        .replace(/[\r\n]+/g, " ")
        .replace(/^["']|["']$/g, "")
        .trim();

    if (!cleaned || cleaned.length > 250) {
        return null;
    }

    return cleaned;
};

// Generate commentary for multiple deliveries in one API request
export const generateCommentariesForBalls = async (balls, fetchImpl = fetch) => {

    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
        throw new CommentaryServiceError(
            "Groq API key is not configured."
        );
    }

    if (
        !Array.isArray(balls) ||
        balls.length === 0 ||
        balls.length > 3
    ) {
        throw new CommentaryServiceError(
            "Commentary batch must contain between 1 and 3 balls."
        );
    }

    const ballData = balls.map(prepareBallData);

    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {

        const response = await fetchImpl(GROQ_API_URL, {
            method: "POST",

            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },

            body: JSON.stringify({
                model: GROQ_MODEL,

                messages: [
                    {
                        role: "system",
                        content:
                            "You are a professional cricket commentator. " +
                            "Generate exactly one short commentary sentence " +
                            "for each supplied cricket delivery. " +
                            "Use only the facts in the supplied data. " +
                            "Never invent player actions, scores, statistics, " +
                            "boundaries or match situations. " +
                            "Do not combine different deliveries. " +
                            "Keep each commentary under 20 words. " +
                            "Return a JSON object with this structure: " +
                            '{"commentaries":[{"seq":123,"commentary":"..."}]}. ' +
                            "Preserve the exact sequence numbers. " +
                            "Do not include Markdown or additional text."
                    },
                    {
                        role: "user",
                        content: JSON.stringify(ballData)
                    }
                ],

                temperature: 0.3,
                max_completion_tokens: 512,
                include_reasoning: false,
                response_format: {
                    type: "json_object"
                },
                stream: false
            }),

            signal: controller.signal
        });

        const data = await response.json().catch(() => null);

        // Handle API errors
        if (!response.ok) {

            console.error(
                "Groq API error:",
                response.status,
                data?.error?.message || "Unknown API error"
            );

            throw new CommentaryServiceError(
                response.status === 429
                    ? "Groq API rate limit reached."
                    : "Commentary generation is unavailable.",
                response.status
            );
        }

        // Extract model response
        const content =
            data?.choices?.[0]?.message?.content;

        if (!content) {
            throw new CommentaryServiceError(
                "Groq returned an empty commentary response."
            );
        }

        // Parse JSON response
        let parsedResponse;

        try {
            parsedResponse = JSON.parse(content);
        } catch {
            throw new CommentaryServiceError(
                "Groq returned invalid JSON commentary."
            );
        }

        const generatedCommentaries =
            parsedResponse.commentaries;

        if (!Array.isArray(generatedCommentaries)) {
            throw new CommentaryServiceError(
                "Groq returned an invalid commentary structure."
            );
        }

        // Match commentary to the correct ball sequence
        const commentaryMap = new Map();

        for (const item of generatedCommentaries) {

            const seq = Number(item.seq);
            const commentary = cleanCommentary(item.commentary);

            if (
                !Number.isSafeInteger(seq) ||
                !commentary ||
                !balls.some(ball => ball.seq === seq) ||
                commentaryMap.has(seq)
            ) {
                throw new CommentaryServiceError(
                    "Groq returned invalid commentary entries."
                );
            }

            commentaryMap.set(seq, commentary);
        }

        // Ensure every ball received exactly one commentary
        if (commentaryMap.size !== balls.length) {
            throw new CommentaryServiceError(
                "Groq did not return commentary for every delivery."
            );
        }

        return commentaryMap;

    } catch (error) {

        if (error instanceof CommentaryServiceError) {
            throw error;
        }

        if (error.name === "AbortError") {
            throw new CommentaryServiceError(
                "Groq commentary request timed out."
            );
        }

        console.error(
            "Commentary service error:",
            error.message
        );

        throw new CommentaryServiceError(
            "Unable to generate cricket commentary."
        );

    } finally {
        clearTimeout(timeout);
    }
};


// Keep individual commentary generation available for testing
export const generateBallCommentary = async (ball) => {

    const results = await generateCommentariesForBalls([ball]);

    return results.get(ball.seq);
};
