//JWT Authentication Middleware
// Now we'll protect routes so only authenticated users can access them.

import jwt from "jsonwebtoken"

export const authenticateUser = (req, res, next) => {
    try {
        
        // 1. get authorization header
        const authHeader = req.headers.authorization
        
        if(!authHeader || !authHeader.startsWith("Bearer ")){
            return res.status(401).json({
                message: "Authentication required"
            })
        }

        // 2. extract token
        const token = authHeader.split(" ")[1]

        if(!token){
            return res.status(401).json({
                message: "Authentication required"
            })
        }

        //3. verify token 

        if(!process.env.JWT_SECRET){
            throw new Error("JWT_SECRET is not configured")
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        )

        //4. attach user information to request 
        req.user = {
            id : decoded.sub,
            role: decoded.role,
        }

        //5.continue to protected route
        next()
    } catch (error) {
        if(
            error.name === "JsonWebTokenError" || 
            error.name === "TokenExpiredError"
        ) {
            return res.status(401).json({
                message: "Inavalid or expired token"
            })
        }

        next(error)
    }
}

// role based authorization middleware
export const authorizedRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if(!req.user){
            return res.status(401).json({
                message: "Authentication required"
            })
        }

        if(!allowedRoles.includes(req.user.role)){
            return res.status(403).json({
                message: "You do not have permission"
            })
        }

        next()
    }
}