
import { prisma } from "../../config/prisma.js";
import { consumeAiDailyBudget } from "./usage.service.js";

// ============================================================
// GROQ CONFIGURATION
// ============================================================

const GROQ_API_URL =
    "https://api.groq.com/openai/v1/chat/completions";

const REQUEST_TIMEOUT_MS = 12000;

const model = () =>
    process.env.SUMMARY_GROQ_MODEL ||
    process.env.GROQ_MODEL ||
    "openai/gpt-oss-20b";


// ============================================================
// BUILD VERIFIED INNINGS FACTS
// Exactly three highlights are generated.
// ============================================================

export const buildInningsSummaryFacts = (balls) => {

    const runs = balls.reduce(
        (sum, ball) => sum + Number(ball.totalRuns || 0),
        0
    );

    const legalBalls = balls.filter(
        (ball) => ball.isLegalDelivery
    ).length;

    const wickets = balls.filter(
        (ball) => ball.isWicket
    ).length;

    const batters = new Map();
    const overs = new Map();
    const wicketBalls = [];

    for (const ball of balls) {

        if (ball.batter) {
            batters.set(
                ball.batter,
                (batters.get(ball.batter) || 0) +
                Number(ball.runsOffBat || 0)
            );
        }

        const overKey = Number(ball.overNumber);

        overs.set(
            overKey,
            (overs.get(overKey) || 0) +
            Number(ball.totalRuns || 0)
        );

        if (ball.isWicket) {
            wicketBalls.push(ball);
        }
    }


    // Find top batter(s).
    const topBatters = [...batters]
        .sort((a, b) => b[1] - a[1])
        .filter(
            (item) =>
                item[1] === Math.max(0, ...batters.values())
        );


    // Find highest-scoring over.
    const bestOver = [...overs]
        .sort((a, b) => b[1] - a[1])[0];


    // Find latest wicket.
    const latestWicket = wicketBalls.at(-1);


    // Calculate overs.
    const oversText =
        `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;


    // Calculate run rate.
    const runRate = legalBalls
        ? Number((runs * 6 / legalBalls).toFixed(2))
        : 0;


    const topNames =
        topBatters.map(([name]) => name).join(" and ") ||
        "No batter recorded";


    // Exactly three factual highlights.
    const highlights = [

        topBatters.length
            ? `${topNames} led the innings with ${topBatters[0][1]} run(s).`
            : "No batter runs were recorded in this innings.",

        bestOver
            ? `Over ${bestOver[0]} produced the most runs: ${bestOver[1]}.`
            : "No over data was recorded.",

        latestWicket
            ? `${wickets} wicket(s) fell; the latest was ${latestWicket.dismissedPlayer || latestWicket.batter}.`
            : `The innings closed at ${runs} runs after ${oversText} overs with no wicket recorded.`
    ];


    return {
        runs,
        wickets,
        legalBalls,
        overs: oversText,
        runRate,
        topBatters,
        highlights
    };
};


// ============================================================
// DETERMINISTIC FALLBACK SUMMARY
// Used when the AI provider is unavailable.
// ============================================================

const deterministicSummary = (innings, facts) => {

    return (
        `Innings ${innings} closed at ` +
        `${facts.runs}/${facts.wickets} in ` +
        `${facts.overs} overs, scoring at ` +
        `${facts.runRate} runs per over.`
    );
};


// ============================================================
// GENERATE SUMMARY USING GROQ QWEN
// ============================================================

export const requestInningsSummary = async (
    innings,
    facts,
    fetchImpl = fetch
) => {

    if (!process.env.GROQ_API_KEY) {
        throw new Error("Groq API key is not configured.");
    }


    // Consume the daily AI budget.
    const configuredBudget = Number.parseInt(
        process.env.SUMMARY_DAILY_AI_BUDGET || "50",
        10
    );

    const dailyBudget =
        Number.isFinite(configuredBudget) && configuredBudget > 0
            ? configuredBudget
            : 50;


    const allowed = await consumeAiDailyBudget(
        "summary",
        dailyBudget
    );

    if (!allowed) {
        throw new Error("Daily summary AI budget exhausted.");
    }


    // Request timeout protection.
    const controller = new AbortController();

    const timeout = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS
    );


    try {

        const response = await fetchImpl(
            GROQ_API_URL,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${process.env.GROQ_API_KEY}`
                },

                body: JSON.stringify({

                    model: model(),

                    // Qwen 3.8 27B instruct-mode settings.
                    temperature: 0.7,
                    top_p: 0.8,

                    reasoning_effort: "none",
                    reasoning_format: "hidden",

                    max_completion_tokens: 180,

                    response_format: {
                        type: "json_object"
                    },

                    messages: [

                        {
                            role: "system",

                            content:
                                'Write one concise cricket innings summary ' +
                                'using only the supplied verified facts. ' +
                                'Do not invent players, events or statistics. ' +
                                'Do not modify the supplied numbers. ' +
                                'Return valid JSON in this exact structure: ' +
                                '{"summary":"Your summary here."}'
                        },

                        {
                            role: "user",

                            content: JSON.stringify({
                                innings,
                                facts
                            })
                        }

                    ]
                }),

                signal: controller.signal
            }
        );


        // Parse provider response safely.
        const data = await response.json().catch(() => null);


        // Handle HTTP errors.
        if (!response.ok) {

            const providerMessage =
                data?.error?.message ||
                `Groq returned HTTP ${response.status}.`;

            throw new Error(
                `Groq summary request failed (${response.status}): ${providerMessage}`
            );
        }


        // Extract generated content.
        const content =
            data?.choices?.[0]?.message?.content;


        if (typeof content !== "string" || !content.trim()) {

            throw new Error(
                "Groq returned an empty summary response."
            );
        }


        // Parse JSON response.
        let parsed;

        try {

            parsed = JSON.parse(content);

        } catch {

            throw new Error(
                "Groq returned invalid JSON."
            );
        }


        // Validate summary.
        const summary =
            typeof parsed.summary === "string"
                ? parsed.summary.trim().replace(/[\r\n]+/g, " ")
                : "";


        if (
            !summary ||
            summary.length > 500
        ) {

            throw new Error(
                "Groq returned an invalid summary."
            );
        }


        return summary;

    } catch (error) {

        if (error.name === "AbortError") {

            throw new Error(
                `Groq summary request timed out after ${REQUEST_TIMEOUT_MS} ms.`
            );
        }

        throw error;

    } finally {

        clearTimeout(timeout);
    }
};


// ============================================================
// GENERATE AND SAVE INNINGS SUMMARY
// ============================================================

export const generateInningsSummary = async (
    matchId,
    inningsNumber
) => {

    // Claim the pending summary.
    // Prevent multiple workers from generating it simultaneously.

    const claimed = await prisma.inningsSummary.updateMany({

        where: {
            matchId,
            inningsNumber,
            status: "PENDING"
        },

        data: {
            status: "PROCESSING"
        }
    });


    if (claimed.count !== 1) {
        return null;
    }


    try {

        // Retrieve all balls for the innings.
        const balls = await prisma.ball.findMany({

            where: {
                matchId,
                inningsNumber
            },

            orderBy: {
                seq: "asc"
            }
        });


        // Calculate verified match facts.
        const facts = buildInningsSummaryFacts(balls);


        let summary;
        let status = "GENERATED";


        // Attempt AI summary.
        try {

            console.log(
                `Generating AI summary for innings ${inningsNumber} using ${model()}`
            );

            summary = await requestInningsSummary(
                inningsNumber,
                facts
            );

            console.log(
                `AI summary successfully generated for innings ${inningsNumber}.`
            );

        } catch (error) {

            console.warn(
                `Innings ${inningsNumber} AI summary unavailable:`,
                error.message
            );

            // Preserve a useful summary even if AI fails.
            summary = deterministicSummary(
                inningsNumber,
                facts
            );

            status = "FAILED";
        }


        // Persist summary and exactly three highlights.
        return await prisma.inningsSummary.update({

            where: {
                matchId_inningsNumber: {
                    matchId,
                    inningsNumber
                }
            },

            data: {
                summary,
                highlights: facts.highlights,
                status
            }
        });


    } catch (error) {

        // Mark processing record as failed if persistence fails.
        await prisma.inningsSummary.updateMany({

            where: {
                matchId,
                inningsNumber,
                status: "PROCESSING"
            },

            data: {
                status: "FAILED",

                summary:
                    "Summary could not be prepared from the stored innings."
            }
        });

        throw error;
    }
};


// ============================================================
// RECOVER PENDING INNINGS SUMMARIES
// ============================================================

export const recoverPendingInningsSummaries = async (
    matchId = "demo"
) => {

    // Recover summaries stuck in PROCESSING.
    const stuck = await prisma.inningsSummary.findMany({

        where: {
            matchId,
            status: "PROCESSING"
        },

        select: {
            inningsNumber: true
        }
    });


    for (const row of stuck) {

        await prisma.inningsSummary.update({

            where: {
                matchId_inningsNumber: {
                    matchId,
                    inningsNumber: row.inningsNumber
                }
            },

            data: {
                status: "PENDING"
            }
        });
    }


    // Find all pending summaries.
    const pending = await prisma.inningsSummary.findMany({

        where: {
            matchId,
            status: "PENDING"
        },

        select: {
            inningsNumber: true
        },

        orderBy: {
            inningsNumber: "asc"
        }
    });


    // Process them without blocking server startup.
    for (const row of pending) {

        void generateInningsSummary(
            matchId,
            row.inningsNumber
        ).catch((error) => {

            console.error(
                "Summary recovery failed:",
                error.message
            );
        });
    }
};
