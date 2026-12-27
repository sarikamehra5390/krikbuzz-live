import test from "node:test";
import assert from "node:assert/strict";
import { createCricketProviderAdapter, mapProviderMatch, normalizeProviderBallEvent, withProviderRetry } from "../src/services/providers/cricket-provider.js";

test("maps provider match and team identifiers to local names", () => {
    assert.deepEqual(mapProviderMatch({ id: "feed-1", teamAId: "in", teamBId: "au", status: "in_progress", timestamp: "2026-12-26T10:00:00Z" }, { matchId: "local-1", teams: { in: "India", au: "Australia" } }), {
        providerMatchId: "feed-1", localMatchId: "local-1", teamA: "India", teamB: "Australia", providerStatus: "in_progress", providerTimestamp: new Date("2026-12-26T10:00:00Z")
    });
});

test("normalizes deliveries, player mapping, provider timestamps, and stable dedupe keys", () => {
    const ball = normalizeProviderBallEvent({ id: "event-9", provider: "score-feed", inningsNumber: 1, overNumber: 2, deliveryNumber: 3, batterId: "p1", bowlerId: "p2", totalRuns: 4, runsOffBat: 4, isLegalDelivery: true, isWicket: false, timestamp: "2026-12-26T10:00:03Z" }, { matchId: "local-1", players: { p1: "Batter One", p2: "Bowler Two" } });
    assert.equal(ball.batter, "Batter One");
    assert.equal(ball.bowler, "Bowler Two");
    assert.equal(ball.dedupeKey, "score-feed:event-9");
    assert.equal(ball.providerTimestamp.toISOString(), "2026-12-26T10:00:03.000Z");
});

test("validates provider adapter methods and retries transient failures", async () => {
    assert.throws(() => createCricketProviderAdapter({ name: "feed" }), /implement listMatches/);
    const adapter = createCricketProviderAdapter({ name: "feed", listMatches: async () => [], getMatchEvents: async () => [] });
    assert.equal(adapter.name, "feed");
    let calls = 0;
    const result = await withProviderRetry(async () => { calls += 1; if (calls < 3) throw new Error("temporary"); return "ok"; }, { delayMs: 1 });
    assert.equal(result, "ok");
    assert.equal(calls, 3);
});
