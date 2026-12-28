import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

const loadUserModel = () => import("../models/userModel.js");

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export const userRegister = async (req, res, next) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required" });
    }
    if (name.length > 100) {
      return res.status(400).json({ message: "Name must be at most 100 characters" });
    }
    if (email.length > 200) {
      return res.status(400).json({ message: "Email must be at most 200 characters" });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: "A valid email is required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters long" });
    }
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ message: "Password must be at most 72 bytes long" });
    }

    const { createUser, getUserdata } = await loadUserModel();
    const existingUser = await getUserdata(email);
    if (existingUser) {
      return res.status(409).json({ message: "Email is already registered" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const result = await createUser(name, email, hashedPassword);

    return res.status(201).json({
      message: "User registered successfully",
      user: { id: result.insertId, name, email },
    });
  } catch (error) {
    return next(error);
  }
};

export const userLogin = async (req, res, next) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const { getUserdata } = await loadUserModel();
    const user = await getUserdata(email);
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ message: "Server configuration error" });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email },
      secret,
      { expiresIn: "1h", algorithm: "HS256" }
    );

    return res.status(200).json({
      message: "Login successful",
      token,
      user: { id: user.id, name: user.name, email: user.email },
    });
  } catch (error) {
    return next(error);
  }
};

export const getProfile = async (req, res, next) => {
  try {
    const { getUserById } = await loadUserModel();
    const user = await getUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    return res.status(200).json({ user });
  } catch (error) {
    return next(error);
  }
};

export const updateProfile = async (req, res, next, deps = {}) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!name || !email) {
      return res.status(400).json({ message: "Name and email are required" });
    }
    if (name.length > 100) {
      return res.status(400).json({ message: "Name must be at most 100 characters" });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: "A valid email is required" });
    }

    const findByEmail =
      deps.getUserdata ||
      (async (...args) => (await loadUserModel()).getUserdata(...args));
    const updateById =
      deps.updateUserProfile ||
      (async (...args) => (await loadUserModel()).updateUserProfile(...args));

    const existingUser = await findByEmail(email);
    if (existingUser && Number(existingUser.id) !== Number(req.user.id)) {
      return res.status(409).json({ message: "Email is already registered" });
    }

    const result = await updateById(req.user.id, name, email);
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.status(200).json({
      message: "Profile updated successfully",
      user: { id: req.user.id, name, email },
    });
  } catch (error) {
    return next(error);
  }
};
