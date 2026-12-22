import express from "express"
import { 
    signupUser, 
    loginUser,
    getCurrentUser,
    logoutUser,
} from "../controllers/auth.controller.js"

import { authenticateUser, authorizedRoles } from "../middleware/auth.middleware.js"

const router = express.Router()

router.post("/signup", signupUser)
router.post("/login", loginUser)

// protected route

router.get("/me", authenticateUser, getCurrentUser)
router.post("/logout" , authenticateUser, logoutUser)

router.get(
    "/admin-test",
    authenticateUser,
    authorizedRoles("ADMIN"),
    (req, res) => {
        res.status(200).json({
            message: "Welcome Admin!",
            user: req.user
        });
    }
);

export default router