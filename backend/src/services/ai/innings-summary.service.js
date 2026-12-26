import { prisma } from "../../config/prisma.js";
import { consumeAiDailyBudget } from "./usage.service.js";

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 12000;
const model = () => process.env.GROQ_MODEL || "openai/gpt-oss-20b";

export const buildInningsSummaryFacts = (balls) => {
    const runs = balls.reduce((sum, ball) => sum + Number(ball.totalRuns || 0), 0);
    const legalBalls = balls.filter((ball) => ball.isLegalDelivery).length;
    const wickets = balls.filter((ball) => ball.isWicket).length;
    const batters = new Map();
    const overs = new Map();
    const wicketBalls = [];
    for (const ball of balls) {
        if (ball.batter) batters.set(ball.batter, (batters.get(ball.batter) || 0) + Number(ball.runsOffBat || 0));
        const overKey = Number(ball.overNumber);
        overs.set(overKey, (overs.get(overKey) || 0) + Number(ball.totalRuns || 0));
        if (ball.isWicket) wicketBalls.push(ball);
    }
    const topBatters = [...batters].sort((a, b) => b[1] - a[1]).filter((item) => item[1] === Math.max(0, ...batters.values()));
    const bestOver = [...overs].sort((a, b) => b[1] - a[1])[0];
    const latestWicket = wicketBalls.at(-1);
    const oversText = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
    const runRate = legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0;
    const topNames = topBatters.map(([name]) => name).join(" and ") || "No batter recorded";
    const highlights = [
        topBatters.length ? `${topNames} led the innings with ${topBatters[0][1]} run(s).` : "No batter runs were recorded in this innings.",
        bestOver ? `Over ${bestOver[0]} produced the most runs: ${bestOver[1]}.` : "No over data was recorded.",
        latestWicket ? `${wickets} wicket(s) fell; the latest was ${latestWicket.dismissedPlayer || latestWicket.batter}.` : `The innings closed at ${runs} runs after ${oversText} overs with no wicket recorded.`
    ];
    return { runs, wickets, legalBalls, overs: oversText, runRate, topBatters, highlights };
};

const deterministicSummary = (innings, facts) => `Innings ${innings} closed at ${facts.runs}/${facts.wickets} in ${facts.overs} overs, scoring at ${facts.runRate} runs per over.`;

export const requestInningsSummary = async (innings, facts, fetchImpl = fetch) => {
    if (!process.env.GROQ_API_KEY) throw new Error("Groq API key is not configured.");
    const allowed = await consumeAiDailyBudget("summary", process.env.SUMMARY_DAILY_AI_BUDGET || 50);
    if (!allowed) throw new Error("Daily summary AI budget exhausted.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetchImpl(GROQ_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
            body: JSON.stringify({
                model: model(),
                temperature: 0.1,
                max_completion_tokens: 180,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: "Write one concise cricket innings summary using only supplied verified facts. Do not add players, events or statistics. Return JSON: {\"summary\":\"...\"}." },
                    { role: "user", content: JSON.stringify({ innings, facts }) }
                ]
            }),
            signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(response.status === 429 ? "Groq rate limit reached." : "Groq summary request failed.");
        const parsed = JSON.parse(data.choices?.[0]?.message?.content || "{}");
        const summary = typeof parsed.summary === "string" ? parsed.summary.trim().replace(/[\r\n]+/g, " ") : "";
        if (!summary || summary.length > 500) throw new Error("Groq returned an invalid summary.");
        return summary;
    } finally { clearTimeout(timeout); }
};

export const generateInningsSummary = async (matchId, inningsNumber) => {
    const claimed = await prisma.inningsSummary.updateMany({
        where: { matchId, inningsNumber, status: "PENDING" },
        data: { status: "PROCESSING" }
    });
    if (claimed.count !== 1) return null;
    try {
        const balls = await prisma.ball.findMany({ where: { matchId, inningsNumber }, orderBy: { seq: "asc" } });
        const facts = buildInningsSummaryFacts(balls);
        let summary;
        let status = "GENERATED";
        try { summary = await requestInningsSummary(inningsNumber, facts); }
        catch (error) {
            console.warn(`Innings ${inningsNumber} AI summary unavailable: ${error.message}`);
            summary = deterministicSummary(inningsNumber, facts);
            status = "FAILED";
        }
        return await prisma.inningsSummary.update({
            where: { matchId_inningsNumber: { matchId, inningsNumber } },
            data: { summary, highlights: facts.highlights, status }
        });
    } catch (error) {
        await prisma.inningsSummary.updateMany({ where: { matchId, inningsNumber, status: "PROCESSING" }, data: { status: "FAILED", summary: "Summary could not be prepared from the stored innings." } });
        throw error;
    }
};

export const recoverPendingInningsSummaries = async (matchId = "demo") => {
    const stuck = await prisma.inningsSummary.findMany({ where: { matchId, status: "PROCESSING" }, select: { inningsNumber: true } });
    for (const row of stuck) await prisma.inningsSummary.update({ where: { matchId_inningsNumber: { matchId, inningsNumber: row.inningsNumber } }, data: { status: "PENDING" } });
    const pending = await prisma.inningsSummary.findMany({ where: { matchId, status: "PENDING" }, select: { inningsNumber: true }, orderBy: { inningsNumber: "asc" } });
    for (const row of pending) void generateInningsSummary(matchId, row.inningsNumber).catch((error) => console.error("Summary recovery failed:", error.message));
};
