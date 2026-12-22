
import "dotenv/config";

import express from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./config/prisma.js";

import authRoutes from "./routes/auth.routes.js";
import matchRoutes from "./routes/match.routes.js";

const app = express();

// Security middleware
app.use(helmet());

// Allow frontend requests
app.use(cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173"
}));

// Parse JSON requests
app.use(express.json());

app.use("/api/auth", authRoutes)

// Health check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

// Database connection check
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


// Handle unknown routes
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

app.listen(PORT, () => {
    console.log(`Krikbuzz API is running on port ${PORT}`);
});
