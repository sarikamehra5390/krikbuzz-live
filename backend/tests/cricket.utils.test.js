
import test from "node:test";
import assert from "node:assert/strict";

import {
    calculateBallScore,
    calculateInningsScore
} from "../src/utils/cricket.utils.js";


test("Dot ball should have zero runs", () => {
    const result = calculateBallScore({
        runsOffBat: 0,
        extras: 0,
        extraType: null,
        isWicket: false
    });

    assert.equal(result.totalRuns, 0);
    assert.equal(result.isLegalDelivery, true);
});


test("Four should add four runs", () => {
    const result = calculateBallScore({
        runsOffBat: 4,
        extras: 0,
        extraType: null,
        isWicket: false
    });

    assert.equal(result.totalRuns, 4);
    assert.equal(result.isLegalDelivery, true);
});


test("Wide should not count as a legal delivery", () => {
    const result = calculateBallScore({
        runsOffBat: 0,
        extras: 1,
        extraType: "WIDE",
        isWicket: false
    });

    assert.equal(result.totalRuns, 1);
    assert.equal(result.isLegalDelivery, false);
});


test("No-ball should not count as a legal delivery", () => {
    const result = calculateBallScore({
        runsOffBat: 0,
        extras: 1,
        extraType: "NO_BALL",
        isWicket: false
    });

    assert.equal(result.totalRuns, 1);
    assert.equal(result.isLegalDelivery, false);
});


test("Bye should count as a legal delivery", () => {
    const result = calculateBallScore({
        runsOffBat: 0,
        extras: 1,
        extraType: "BYE",
        isWicket: false
    });

    assert.equal(result.totalRuns, 1);
    assert.equal(result.isLegalDelivery, true);
});


test("Innings score should calculate runs, wickets and overs", () => {
    const balls = [
        {
            totalRuns: 4,
            isWicket: false,
            isLegalDelivery: true
        },
        {
            totalRuns: 1,
            isWicket: false,
            isLegalDelivery: true
        },
        {
            totalRuns: 1,
            isWicket: false,
            isLegalDelivery: false
        },
        {
            totalRuns: 0,
            isWicket: false,
            isLegalDelivery: true
        },
        {
            totalRuns: 6,
            isWicket: false,
            isLegalDelivery: true
        },
        {
            totalRuns: 1,
            isWicket: false,
            isLegalDelivery: true
        }
    ];

    const result = calculateInningsScore(balls);

    assert.equal(result.runs, 13);
    assert.equal(result.wickets, 0);
    assert.equal(result.legalBalls, 5);
    assert.equal(result.overs, "0.5");
    assert.equal(result.runRate, 15.6);
});


test("Six legal deliveries should complete one over", () => {
    const balls = Array.from({ length: 6 }, () => ({
        totalRuns: 1,
        isWicket: false,
        isLegalDelivery: true
    }));

    const result = calculateInningsScore(balls);

    assert.equal(result.runs, 6);
    assert.equal(result.legalBalls, 6);
    assert.equal(result.overs, "1.0");
    assert.equal(result.runRate, 6);
});


test("Wickets should be counted correctly", () => {
    const balls = [
        {
            totalRuns: 0,
            isWicket: true,
            isLegalDelivery: true
        },
        {
            totalRuns: 1,
            isWicket: false,
            isLegalDelivery: true
        }
    ];

    const result = calculateInningsScore(balls);

    assert.equal(result.wickets, 1);
    assert.equal(result.runs, 1);
});
