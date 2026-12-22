
import express from "express";

import {
    getAllMatches,
    getMatchBalls
} from "../controllers/match.controller.js";

const router = express.Router();

router.get("/", getAllMatches);

router.get("/:id/balls", getMatchBalls);

export default router;
