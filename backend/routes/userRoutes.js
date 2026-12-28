import express from "express";

import { userRegister, userLogin, getProfile, updateProfile } from "../controllers/userContoller.js";
import { authMiddleware } from "../middlewares/authMiddleware.js";
import { authRateLimiter } from "../middlewares/rateLimitMiddleware.js";

const router = express.Router();

router.post("/register", authRateLimiter, userRegister);
router.post("/login", authRateLimiter, userLogin);
router.get("/profile", authMiddleware, getProfile);
router.put("/profile", authMiddleware, updateProfile);

export default router;
