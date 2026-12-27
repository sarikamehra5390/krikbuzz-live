
import "dotenv/config";

import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "node:http";

import { prisma } from "./config/prisma.js";
import { closeRedisClient } from "./services/redis/redis-runtime.js";

import authRoutes from "./routes/auth.routes.js";
import matchRoutes from "./routes/match.routes.js";
import pushRoutes from "./routes/push.routes.js";

import { startDemoSimulator, stopDemoSimulator } from "./services/simulator/simulator.service.js";

import {
    attachWebSocketServer,
    closeWebSocketServer
} from "./services/websocket/websocket.service.js";

const app = express();

// Security middleware
app.use(helmet());

// CORS
app.use(cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173"
}));

// JSON middleware
app.use(express.json());

// Auth routes
app.use("/api/auth", authRoutes);

// Health check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

// Database check
app.get("/api/db-check", async (req, res, next) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.status(200).json({
            status: "connected",
            database: "PostgreSQL"
        });
    } catch (error) {
        next(error);
    }
});

// Match routes
app.use("/api/matches", matchRoutes);
app.use("/api/push", pushRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        error: "Route not found"
    });
});

// Centralized error handler
app.use((err, req, res, next) => {
    console.error(err);

    res.status(500).json({
        error: "Internal server error"
    });
});

const PORT = process.env.PORT || 5000;

// Create one HTTP server for Express and WebSockets
const server = createServer(app);

// Attach WebSocket server
attachWebSocketServer(server);

let shuttingDown = false;
const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down gracefully.`);
    stopDemoSimulator();
    await closeWebSocketServer();
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
    await closeRedisClient();
};

process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });

// Start server
server.listen(PORT, "0.0.0.0", () => {
    console.log(`Krikbuzz API is running on port ${PORT}`);

   void startDemoSimulator().catch((error) => {
    console.error("Failed to start demo simulator:", error);
});
});
