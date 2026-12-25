import test from "node:test";
import assert from "node:assert/strict";
import { generateCommentariesForBalls, CommentaryServiceError } from "../src/services/ai/commentary.service.js";

const balls = [
    { id: "a", seq: 9, batter: "A Batter", bowler: "B Bowler", inningsNumber: 1, overNumber: 2, deliveryNumber: 3, runsOffBat: 4, extras: 0, totalRuns: 4, extraType: null, isWicket: false },
    { id: "b", seq: 10, batter: "A Batter", bowler: "B Bowler", inningsNumber: 1, overNumber: 2, deliveryNumber: 4, runsOffBat: 0, extras: 0, totalRuns: 0, extraType: null, isWicket: true }
];

test("commentary batches map each bounded provider line to its actual sequence", async () => {
    process.env.GROQ_API_KEY = "mock-key";
    let requestBody;
    const fetchMock = async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ commentaries: [
            { seq: 9, commentary: "A Batter adds four runs." },
            { seq: 10, commentary: "A wicket falls on the next delivery." }
        ] }) } }] }) };
    };
    const result = await generateCommentariesForBalls(balls, fetchMock);
    assert.equal(requestBody.messages[1].content.includes('"seq":9'), true);
    assert.equal(result.get(9), "A Batter adds four runs.");
    assert.equal(result.get(10), "A wicket falls on the next delivery.");
});

test("commentary rejects a provider response that omits a delivery", async () => {
    process.env.GROQ_API_KEY = "mock-key";
    const fetchMock = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ commentaries: [{ seq: 9, commentary: "A Batter adds four runs." }] }) } }] }) });
    await assert.rejects(generateCommentariesForBalls(balls, fetchMock), CommentaryServiceError);
});
