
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
