import test from "node:test";
import assert from "node:assert/strict";
import { buildInningsSummaryFacts } from "../src/services/ai/innings-summary.service.js";

test("innings recap facts use recorded totals and produce exactly three highlights", () => {
    const facts = buildInningsSummaryFacts([
        { batter: "A", bowler: "X", runsOffBat: 4, totalRuns: 4, isLegalDelivery: true, isWicket: false, overNumber: 1 },
        { batter: "B", bowler: "X", runsOffBat: 1, totalRuns: 2, isLegalDelivery: false, isWicket: false, overNumber: 1 },
        { batter: "A", bowler: "Y", runsOffBat: 0, totalRuns: 0, isLegalDelivery: true, isWicket: true, dismissedPlayer: "A", overNumber: 1 }
    ]);
    assert.equal(facts.runs, 6);
    assert.equal(facts.wickets, 1);
    assert.equal(facts.legalBalls, 2);
    assert.equal(facts.overs, "0.2");
    assert.equal(facts.runRate, 18);
    assert.equal(facts.highlights.length, 3);
    assert.match(facts.highlights[0], /A led the innings with 4 run/);
    assert.match(facts.highlights[2], /latest was A/);
});
