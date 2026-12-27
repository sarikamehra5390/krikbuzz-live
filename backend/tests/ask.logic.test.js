import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { answerFromDatabase, getSafeUnsupportedAnswer } from "../src/services/ai/ask.service.js";

const context = {
    score: { runs: 28, wickets: 1, overs: "4.3", legalBalls: 27, runRate: 6.22 },
    batters: [{ name: "Asha Batter", runs: 14 }, { name: "Bea Batter", runs: 14 }, { name: "Cee Batter", runs: 0 }],
    bowlers: [{ name: "Dev Bowler", runsConceded: 9 }],
    latestDelivery: { sequence: 27, over: 5, delivery: 3, batter: "Asha Batter", bowler: "Dev Bowler", runs: 2, wicket: false }
};

test("deterministic Ask Match reports verified score and legal-ball run rate", () => {
    assert.equal(answerFromDatabase("What is the current score?", context), "The current score is 28/1 in 4.3 overs.");
    assert.equal(answerFromDatabase("What is the run rate?", context), "The current run rate is 6.22 runs per over.");
});

test("deterministic Ask Match reports tied top scorers and individual facts", () => {
    assert.match(answerFromDatabase("Who is the top scorer?", context), /Asha Batter and Bea Batter are tied/);
    assert.match(answerFromDatabase("How many runs has Asha Batter scored?", context), /14 runs/);
    assert.match(answerFromDatabase("How many runs did Dev Bowler concede?", context), /9 runs/);
});

test("unsupported questions are left for the provider or safe fallback", () => {
    assert.equal(answerFromDatabase("What will happen next over?", context), null);
});

test("unknown player statistics and unrelated questions are refused before reaching the provider", () => {
    assert.equal(getSafeUnsupportedAnswer("How many runs did Unknown Player score?", context), "That statistic is not available in the current match data.");
    assert.equal(getSafeUnsupportedAnswer("What did Unknown Player do?", context), "That player is not present in the current match data.");
    assert.match(getSafeUnsupportedAnswer("What is the weather?", context), /stored match data/);
    assert.match(getSafeUnsupportedAnswer("Who will win the next over?", context), /stored match data/);
});
