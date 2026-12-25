
import express from "express";

import {
    getAllMatches,
    getMatchBalls
} from "../controllers/match.controller.js";

import {
    submitPrediction
} from "../controllers/prediction.controller.js";

import {
    getLeaderboard
} from "../controllers/leaderboard.controller.js";

import {
    sendChatMessage
} from "../controllers/chat.controller.js";

import {
    askMatch
} from "../controllers/ask.controller.js";

import {
    authenticateUser
} from "../middleware/auth.middleware.js";

import {
    chatRateLimiter
} from "../middleware/chatRateLimit.middleware.js";

const router = express.Router();

// Get all matches
router.get("/", getAllMatches);

// Get ball-by-ball data
router.get("/:id/balls", getMatchBalls);

// Submit prediction
router.post(
    "/:id/predictions",
    authenticateUser,
    submitPrediction
);

// Get match leaderboard
router.get("/:id/leaderboard", getLeaderboard);

// Send fan chat message
router.post(
    "/:id/chat",
    authenticateUser,
    chatRateLimiter,
    sendChatMessage
);

// Ask questions about a match
router.post(
    "/:id/ask",
    authenticateUser,
    askMatch
);

export default router;
