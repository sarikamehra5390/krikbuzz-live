import test from "node:test";
import assert from "node:assert/strict";
import { buildOfflineScorecardSnapshot } from "../src/services/offlineScorecard.js";

test("saved scorecard statistics come from current-innings ball records", () => {
  const snapshot = buildOfflineScorecardSnapshot({ id: "demo", teamA: "India", teamB: "Australia", currentInnings: 2, status: "LIVE" }, [
    { id: "a", seq: 1, inningsNumber: 1, totalRuns: 6, isWicket: false, isLegalDelivery: true },
    { id: "b", seq: 2, inningsNumber: 2, totalRuns: 4, runsOffBat: 4, isWicket: false, isLegalDelivery: true },
    { id: "c", seq: 3, inningsNumber: 2, totalRuns: 1, isWicket: true, isLegalDelivery: true },
    { id: "d", seq: 4, inningsNumber: 2, totalRuns: 1, isWicket: false, isLegalDelivery: false, extraType: "WIDE" }
  ], "2026-12-26T12:00:00.000Z");
  assert.deepEqual(snapshot.stats, { runs: 6, wickets: 1, legal: 2, overs: "0.2", rate: "18.00" });
  assert.equal(snapshot.deliveries[0].seq, 4);
  assert.equal(snapshot.savedAt, "2026-12-26T12:00:00.000Z");
});

test("cached delivery history is capped at the latest 60 actual records", () => {
  const balls = Array.from({ length: 70 }, (_, index) => ({ seq: index + 1, inningsNumber: 1, isLegalDelivery: true, totalRuns: 0 }));
  const snapshot = buildOfflineScorecardSnapshot({ id: "demo", teamA: "India", teamB: "Australia", currentInnings: 1, status: "LIVE" }, balls);
  assert.equal(snapshot.deliveries.length, 60);
  assert.equal(snapshot.deliveries[0].seq, 70);
  assert.equal(snapshot.deliveries.at(-1).seq, 11);
});
