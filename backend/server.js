import dotenv from "dotenv";
console.log('DEBUG: server.js loaded');
import express from "express";
import cors from "cors";

import "./config/db.js";
import userRoutes from "./routes/userRoutes.js";
import groupRoutes from "./routes/groupRoutes.js";
import personalRoutes from "./routes/personalRoutes.js";
import personalImportRoutes from "./routes/personalImportRoutes.js";
import reportsRoutes from "./routes/reportsRoutes.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";
import { validateEnv } from "./config/env.js";

dotenv.config();

const missingEnv = validateEnv();
if (missingEnv.length > 0) {
  console.error(`Missing required environment variables: ${missingEnv.join(", ")}`);
}

const app = express();

const configuredOrigins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && configuredOrigins.length === 0) {
  console.error(
    "Missing required environment variable: FRONTEND_ORIGIN (required in production for CORS)"
  );
  process.exit(1);
}

const corsOptions =
  configuredOrigins.length === 0
    ? undefined // local/dev backward-compatible: allow all origins
    : {
        origin(origin, callback) {
          // Allow non-browser/server requests with no Origin header.
          if (!origin || configuredOrigins.includes(origin)) {
            return callback(null, true);
          }
          return callback(new Error("CORS origin not allowed"));
        },
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
      };

app.use(cors(corsOptions));
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use("/api/user", userRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/personal", personalRoutes);
app.use("/api/personal", personalImportRoutes);
app.use("/api/reports", reportsRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT || process.env.port || 5000;

app.listen(PORT, () => {
  console.log(`SpendLend Server is running on port ${PORT}`);
});
