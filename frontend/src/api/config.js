/* global process */
const envBaseUrl =
  (typeof globalThis !== "undefined" && globalThis.__SPENDLEND_API_BASE_URL__) ||
  (typeof import.meta !== "undefined" &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === "string" &&
    import.meta.env.VITE_API_BASE_URL) ||
  (typeof process !== "undefined" && process.env && process.env.VITE_API_BASE_URL) ||
  "/api";

export const API_BASE_URL = String(envBaseUrl).replace(/\/+$/, "");
