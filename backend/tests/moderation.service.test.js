import test from "node:test";
import assert from "node:assert/strict";
import { moderateMessage, ModerationServiceError } from "../src/services/ai/moderation.service.js";

const budget = async () => true;
const response = (flagged, categories = {}) => ({ ok: true, json: async () => ({ results: [{ flagged, categories }] }) });

test("moderation accepts a clean provider result", async () => {
    process.env.OPENAI_API_KEY = "mock-key";
    const result = await moderateMessage("A great shot", { consumeBudget: budget, fetchImpl: async () => response(false) });
    assert.deepEqual(result, { flagged: false, flaggedCategories: [] });
});

test("moderation blocks a flagged provider result", async () => {
    process.env.OPENAI_API_KEY = "mock-key";
    const result = await moderateMessage("blocked content", { consumeBudget: budget, fetchImpl: async () => response(true, { harassment: true }) });
    assert.deepEqual(result, { flagged: true, flaggedCategories: ["harassment"] });
});

test("moderation fails closed when the provider is unavailable or budget is exhausted", async () => {
    process.env.OPENAI_API_KEY = "mock-key";
    await assert.rejects(moderateMessage("text", { consumeBudget: async () => false }), ModerationServiceError);
    await assert.rejects(moderateMessage("text", { consumeBudget: budget, fetchImpl: async () => { throw new Error("offline"); } }), ModerationServiceError);
});
