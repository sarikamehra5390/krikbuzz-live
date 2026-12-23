
import express from "express";

import {
    getAllMatches,
    getMatchBalls
} from "../controllers/match.controller.js";

import {
    submitPrediction
} from "../controllers/prediction.controller.js";

import {
    authenticateUser
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", getAllMatches);

router.get("/:id/balls", getMatchBalls);

// Protected prediction route
router.post(
    "/:id/predictions",
    authenticateUser,
    submitPrediction
);

export default router;
