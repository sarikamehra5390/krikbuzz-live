
import express from "express";

import {
    getAllMatches,
    getMatchBalls,
    simulateMatchDelivery,
    getInningsSummaries
} from "../controllers/match.controller.js";

import {
    submitPrediction
} from "../controllers/prediction.controller.js";

import {
    getLeaderboard
} from "../controllers/leaderboard.controller.js";

import {
    sendChatMessage,
    getChatHistory
} from "../controllers/chat.controller.js";

import {
    askMatch
} from "../controllers/ask.controller.js";

import {
    authenticateUser,
    authorizedRoles
} from "../middleware/auth.middleware.js";

import {
    chatRateLimiter
} from "../middleware/chatRateLimit.middleware.js";

const router = express.Router();

router.post(
    "/:id/simulate",
    authenticateUser,
    authorizedRoles("ADMIN"),
    simulateMatchDelivery
);

// Get all matches
router.get("/", getAllMatches);

// Get ball-by-ball data
router.get("/:id/balls", getMatchBalls);
router.get("/:id/summaries", getInningsSummaries);

// Submit prediction
router.post(
    "/:id/predictions",
    authenticateUser,
    submitPrediction
);

// Get match leaderboard
router.get("/:id/leaderboard", getLeaderboard);

// Send fan chat message
router.get(
    "/:id/chat",
    authenticateUser,
    getChatHistory
);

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
