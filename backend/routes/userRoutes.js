import express from "express";

import { userRegister, userLogin, getProfile } from "../controllers/userContoller.js";
import { authMiddleware } from "../middlewares/authMiddleware.js";

const router = express.Router();

router.post("/register", userRegister);
router.post("/login", userLogin);
router.get("/profile", authMiddleware, getProfile);

export default router;
