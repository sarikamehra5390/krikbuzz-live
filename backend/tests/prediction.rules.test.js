import test from "node:test";
import assert from "node:assert/strict";
import { buildLeaderboard, calculatePredictionPoints, getRunsBucket, isOverComplete, nextPredictionOver } from "../src/services/prediction/prediction.rules.js";

test("prediction buckets follow the documented run ranges", () => {
    assert.deepEqual([0, 5, 6, 10, 11].map(getRunsBucket), ["0-5", "0-5", "6-10", "6-10", "11+"]);
});

test("prediction points award exact, adjacent and non-adjacent values", () => {
    assert.equal(calculatePredictionPoints("6-10", "6-10"), 10);
    assert.equal(calculatePredictionPoints("0-5", "6-10"), 3);
    assert.equal(calculatePredictionPoints("11+", "0-5"), 0);
});

test("the target is the next over after the latest recorded ball", () => {
    assert.equal(nextPredictionOver(null), 1);
    assert.equal(nextPredictionOver({ overNumber: 4 }), 5);
});

test("only six legal deliveries complete an over", () => {
    assert.equal(isOverComplete(5), false);
    assert.equal(isOverComplete(6), true);
});

test("leaderboard totals and tied ranks are deterministic", () => {
    const rows = [
        { userId: "a", points: 10, user: { name: "A" } },
        { userId: "a", points: 3, user: { name: "A" } },
        { userId: "b", points: 10, user: { name: "B" } },
        { userId: "b", points: 3, user: { name: "B" } },
        { userId: "c", points: 0, user: { name: "C" } }
    ];
    const result = buildLeaderboard(rows);
    assert.deepEqual(result.map(({ name, totalPoints, rank }) => ({ name, totalPoints, rank })), [
        { name: "A", totalPoints: 13, rank: 1 },
        { name: "B", totalPoints: 13, rank: 1 },
        { name: "C", totalPoints: 0, rank: 3 }
    ]);
});
