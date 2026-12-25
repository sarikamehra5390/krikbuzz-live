
import { z } from "zod";

import { prisma } from "../config/prisma.js";

import {
    moderateMessage,
    ModerationServiceError
} from "../services/ai/moderation.service.js";

import {
    broadcastChatMessage
} from "../services/websocket/websocket.service.js";

// Validate chat request body
const chatSchema = z.object({
    text: z.string()
        .trim()
        .min(1, "Message cannot be empty")
        .max(500, "Message cannot exceed 500 characters")
});

// GET /api/matches/:id/chat?limit=50&before=<messageId>
export const getChatHistory = async (req, res, next) => {
    try {
        const matchId = req.params.id;
        const parsedLimit = Number(req.query.limit ?? 50);
        if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
            return res.status(400).json({ message: "Limit must be between 1 and 100" });
        }

        const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
        if (!match) return res.status(404).json({ message: "Match not found" });

        let beforeDate;
        if (req.query.before) {
            const cursor = await prisma.chatMessage.findFirst({
                where: { id: String(req.query.before), matchId, moderationStatus: "APPROVED" },
                select: { createdAt: true }
            });
            if (!cursor) return res.status(400).json({ message: "Invalid chat cursor" });
            beforeDate = cursor.createdAt;
        }

        const rows = await prisma.chatMessage.findMany({
            where: {
                matchId,
                moderationStatus: "APPROVED",
                ...(beforeDate ? { OR: [
                    { createdAt: { lt: beforeDate } },
                    { createdAt: beforeDate, id: { lt: String(req.query.before) } }
                ] } : {})
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: parsedLimit,
            select: { id: true, matchId: true, userId: true, text: true, createdAt: true, user: { select: { name: true } } }
        });
        const messages = rows.reverse().map(({ user, ...message }) => ({ ...message, userName: user.name }));
        return res.status(200).json({ messages, nextCursor: rows.length === parsedLimit ? rows[0]?.id ?? null : null });
    } catch (error) { next(error); }
};

// Send a fan chat message
export const sendChatMessage = async (req, res, next) => {

    try {
        // 1. Validate request body
        const validation = chatSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: "Invalid chat message",
                errors: validation.error.issues
            });
        }

        const { text } = validation.data;

        // 2. Get match and authenticated user
        const matchId = req.params.id;
        const userId = req.user.id;

        // 3. Verify that the match exists
        const match = await prisma.match.findUnique({
            where: { id: matchId },
            select: { id: true }
        });

        if (!match) {
            return res.status(404).json({
                message: "Match not found"
            });
        }

        // 4. Run AI moderation before saving or broadcasting
        const moderation = await moderateMessage(text);

        // 5. If flagged, save a blocked moderation record
        if (moderation.flagged) {

            await prisma.chatMessage.create({
                data: {
                    userId,
                    matchId,
                    text,
                    moderationStatus: "BLOCKED",
                    moderationReason:
                        moderation.flaggedCategories.join(", ")
                }
            });

            return res.status(422).json({
                message: "Message rejected by AI moderation",
                categories: moderation.flaggedCategories
            });
        }

        // 6. Save approved message in PostgreSQL
        const savedMessage = await prisma.chatMessage.create({
            data: {
                userId,
                matchId,
                text,
                moderationStatus: "APPROVED"
            },
            include: {
                user: {
                    select: {
                        name: true
                    }
                }
            }
        });

        // 7. Prepare public WebSocket message
        const publicMessage = {
            id: savedMessage.id,
            matchId: savedMessage.matchId,
            userId: savedMessage.userId,
            userName: savedMessage.user.name,
            text: savedMessage.text,
            createdAt: savedMessage.createdAt
        };

        // 8. Broadcast approved message to connected fans
        const deliveredCount = broadcastChatMessage(publicMessage);

        // 9. Return response
        return res.status(201).json({
            message: "Chat message sent successfully",
            chatMessage: publicMessage,
            deliveredCount
        });

    } catch (error) {

        // Fail closed if moderation service is unavailable
        if (error instanceof ModerationServiceError) {
            return res.status(503).json({
                message: "Chat moderation is temporarily unavailable. Please try again."
            });
        }

        next(error);
    }
};
