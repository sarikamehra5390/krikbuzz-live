import express from "express";
import { authenticateUser } from "../middleware/auth.middleware.js";
import { createPushSubscription, deletePushSubscription, getPushConfig, getPushSubscriptions } from "../controllers/push.controller.js";

const router = express.Router();
router.get("/config", getPushConfig);
router.get("/subscriptions", authenticateUser, getPushSubscriptions);
router.post("/subscriptions", authenticateUser, createPushSubscription);
router.delete("/subscriptions/:id", authenticateUser, deletePushSubscription);
export default router;
