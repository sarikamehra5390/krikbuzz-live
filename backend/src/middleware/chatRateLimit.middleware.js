import { rateLimit } from "express-rate-limit"
import { distributedRateLimitStore } from "../services/redis/redis-runtime.js"

export const chatRateLimiter = rateLimit({

    // 10 second time window
    windowMs: 10 * 1000,

    // maximum 5 message per user 
    limit: 5,
    store: distributedRateLimitStore,
    passOnStoreError: Boolean(distributedRateLimitStore),

    // Identify users using their authentiction user id
    keyGenerator: (req) => req.user.id,

    // return rate-limit information is response headers
    standardHeaders: true,
    legacyHeaders: false,

    // custom response when the limit is exceeded
    handler: (req, res) => {
        return res.status(429).json({
            message: "Too many chat messages. Please try again after 10 seconds."
        })
    },

})
