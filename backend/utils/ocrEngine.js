// Local OCR engine wrapper around the Tesseract command line executable.
// No shell is used, inputs are written to a private temp directory, and all
// temporary files are removed whether OCR succeeds or fails.

import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const DEFAULT_OCR_LANGUAGE = "eng";
export const DEFAULT_OCR_TIMEOUT_MS = 30_000;
export const DEFAULT_OCR_PSM = 6;

const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const MAX_LANGUAGE_LENGTH = 64;
const LANGUAGE_PATTERN = /^[A-Za-z0-9_.+-]+(?:\+[A-Za-z0-9_.+-]+)*$/;
const TEMP_PREFIX = "spendlend-ocr-";

export class OCRError extends Error {
  constructor(code, message, cause) {
    super(message || code);
    this.name = "OCRError";
    this.code = code;
    if (cause) this.cause = cause;
  }
}

const isFile = (candidate) => {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
};

const findInPath = (name) => {
  const pathValue = process.env.PATH || "";
  const directories = pathValue.split(path.delimiter).filter(Boolean);
  const candidates =
    process.platform === "win32" && !path.extname(name)
      ? [name, `${name}.exe`, `${name}.cmd`, `${name}.bat`]
      : [name];

  for (const directory of directories) {
    const cleanDir = directory.replace(/^"|"$/g, "");
    if (!cleanDir) continue;
    for (const candidate of candidates) {
      const fullPath = path.join(cleanDir, candidate);
      if (isFile(fullPath)) return fullPath;
    }
  }
  return null;
};

/**
 * Resolve the Tesseract executable without invoking a shell.
 * Priority: explicit option > TESSERACT_PATH env > common install dirs > PATH.
 */
export const resolveTesseractPath = (options = {}) => {
  const explicit =
    typeof options.tesseractPath === "string" && options.tesseractPath.trim()
      ? options.tesseractPath.trim()
      : typeof process.env.TESSERACT_PATH === "string" &&
          process.env.TESSERACT_PATH.trim()
        ? process.env.TESSERACT_PATH.trim()
        : null;

  if (explicit) {
    if (isFile(explicit)) return explicit;
    if (!explicit.includes(path.sep) && !explicit.includes("/")) {
      return findInPath(explicit);
    }
    return null;
  }

  const candidates = [];
  if (process.platform === "win32") {
    if (process.env.ProgramFiles) {
      candidates.push(
        path.join(process.env.ProgramFiles, "Tesseract-OCR", "tesseract.exe")
      );
    }
    if (process.env["ProgramFiles(x86)"]) {
      candidates.push(
        path.join(
          process.env["ProgramFiles(x86)"],
          "Tesseract-OCR",
          "tesseract.exe"
        )
      );
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push(
        path.join(
          process.env.LOCALAPPDATA,
          "Programs",
          "Tesseract-OCR",
          "tesseract.exe"
        )
      );
      candidates.push(
        path.join(process.env.LOCALAPPDATA, "Tesseract-OCR", "tesseract.exe")
      );
    }
    if (process.env.USERPROFILE) {
      candidates.push(
        path.join(
          process.env.USERPROFILE,
          "scoop",
          "apps",
          "tesseract",
          "current",
          "tesseract.exe"
        )
      );
    }
  } else {
    candidates.push("/usr/bin/tesseract", "/usr/local/bin/tesseract");
  }

  for (const candidate of candidates) {
    if (isFile(candidate)) return candidate;
  }

  return findInPath("tesseract");
};

export const normalizeLanguage = (language) => {
  const envLanguage =
    (process.env.TESSERACT_LANG && process.env.TESSERACT_LANG.trim()) ||
    (process.env.OCR_LANGUAGE && process.env.OCR_LANGUAGE.trim()) ||
    DEFAULT_OCR_LANGUAGE;
  const value =
    typeof language === "string" && language.trim()
      ? language.trim()
      : envLanguage;
  if (value.length > MAX_LANGUAGE_LENGTH || !LANGUAGE_PATTERN.test(value)) {
    throw new OCRError(
      "INVALID_OCR_LANGUAGE",
      "OCR language must contain only letters, digits, '_', '-', '+', and '.'"
    );
  }
  return value;
};

const normalizePsm = (psm) => {
  if (psm === undefined || psm === null || psm === "") return DEFAULT_OCR_PSM;
  const value = Number(psm);
  if (!Number.isInteger(value) || value < 0 || value > 13) {
    throw new OCRError("INVALID_OCR_PSM", "OCR PSM must be an integer from 0 to 13");
  }
  return value;
};

const normalizeTimeout = (timeoutMs) => {
  if (timeoutMs === undefined || timeoutMs === null || timeoutMs === "") {
    return DEFAULT_OCR_TIMEOUT_MS;
  }
  const value = Number(timeoutMs);
  if (!Number.isFinite(value) || value <= 0) {
    return DEFAULT_OCR_TIMEOUT_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)));
};

export const parseTesseractVersion = (output) => {
  if (typeof output !== "string") return null;
  const match = output.match(/tesseract[^\d]*(\d+(?:\.\d+)*)/i);
  if (match) return match[1];
  const firstLine = output.split(/\r?\n/).find((line) => line.trim());
  return firstLine ? firstLine.trim() : null;
};

export const parseLanguageList = (output) => {
  if (typeof output !== "string") return [];
  const languages = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^list of available languages/i.test(line)) continue;
    if (!LANGUAGE_PATTERN.test(line)) continue;
    if (!languages.includes(line)) languages.push(line);
  }
  return languages;
};

const sanitizeProcessOutput = (value) => {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 300);
};

const runProcess = (executable, args, options = {}) => {
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const maxOutputBytes = options.maxOutputBytes || MAX_OUTPUT_BYTES;

  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timedOut = false;
    let killTimer = null;

    let child;
    try {
      child = spawn(executable, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(
        new OCRError(
          error && error.code === "ENOENT"
            ? "OCR_UNAVAILABLE"
            : "OCR_FAILED",
          `Failed to start Tesseract: ${error.message || "unknown error"}`,
          error
        )
      );
      return;
    }

    const timeoutError = () =>
      new OCRError("OCR_TIMEOUT", `Tesseract timed out after ${timeoutMs} ms`);

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      fn(value);
    };

    const killChild = () => {
      try {
        child.kill();
      } catch {
        // process may already have exited
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
      // Wait briefly for the process to close so file handles are released
      // before the caller cleans up temporary files.
      killTimer = setTimeout(() => {
        finish(reject, timeoutError());
      }, 750);
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      if (settled) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxOutputBytes) {
        killChild();
        finish(
          reject,
          new OCRError("OCR_OUTPUT_TOO_LARGE", "Tesseract output exceeded limit")
        );
        return;
      }
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk) => {
      if (settled) return;
      stderrBytes += chunk.length;
      if (stderrBytes > maxOutputBytes) {
        killChild();
        finish(
          reject,
          new OCRError("OCR_OUTPUT_TOO_LARGE", "Tesseract output exceeded limit")
        );
        return;
      }
      stderr += chunk.toString("utf8");
    });

    child.on("error", (error) => {
      if (timedOut) return;
      finish(
        reject,
        new OCRError(
          error && error.code === "ENOENT"
            ? "OCR_UNAVAILABLE"
            : "OCR_FAILED",
          `Failed to start Tesseract: ${error.message || "unknown error"}`,
          error
        )
      );
    });

    child.on("close", (code, signal) => {
      if (timedOut) {
        finish(reject, timeoutError());
        return;
      }
      if (code === 0) {
        finish(resolve, { stdout, stderr, code: 0, signal: signal || null });
      } else {
        finish(
          reject,
          new OCRError(
            "OCR_FAILED",
            `Tesseract exited with code ${code}: ${sanitizeProcessOutput(stderr || stdout)}`
          )
        );
      }
    });
  });
};

/**
 * Detect Tesseract availability, version, and installed languages.
 * Never throws; failures are returned as { available: false }.
 */
export const getTesseractInfo = async (options = {}) => {
  const executable = resolveTesseractPath(options);
  if (!executable) {
    return {
      available: false,
      path: null,
      version: null,
      languages: [],
      error: "OCR_UNAVAILABLE",
      message: "Tesseract executable was not found",
    };
  }

  try {
    const versionResult = await runProcess(executable, ["--version"], {
      timeoutMs: options.timeoutMs || 5_000,
    });
    const version = parseTesseractVersion(
      `${versionResult.stdout}\n${versionResult.stderr}`
    );

    let languages = [];
    try {
      const langResult = await runProcess(executable, ["--list-langs"], {
        timeoutMs: options.timeoutMs || 5_000,
      });
      languages = parseLanguageList(`${langResult.stdout}\n${langResult.stderr}`);
    } catch {
      languages = [];
    }

    return {
      available: true,
      path: executable,
      version,
      languages,
      error: null,
    };
  } catch (error) {
    return {
      available: false,
      path: executable,
      version: null,
      languages: [],
      error: error && error.code ? error.code : "OCR_UNAVAILABLE",
      message: error && error.message ? error.message : "Tesseract check failed",
    };
  }
};

/**
 * Parse Tesseract TSV output into page-level line/word structures.
 * Coordinates remain in image pixels; confidence is normalized to 0..1.
 */
export const parseTesseractTSV = (tsv, pageNumber = 1) => {
  const linesByKey = new Map();
  const input = typeof tsv === "string" ? tsv : "";
  const rows = input.split(/\r?\n/);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const parts = row.split("\t");
    if (parts.length < 12) continue;

    const level = Number(parts[0]);
    if (level !== 5) continue; // word level

    const text = parts.slice(11).join("\t").trim();
    if (!text) continue;

    const pageNum = Number(parts[1]) || pageNumber;
    const blockNum = Number(parts[2]) || 0;
    const parNum = Number(parts[3]) || 0;
    const lineNum = Number(parts[4]) || 0;
    const left = Number(parts[6]) || 0;
    const top = Number(parts[7]) || 0;
    const width = Number(parts[8]) || 0;
    const height = Number(parts[9]) || 0;
    const rawConf = Number(parts[10]);
    const confidence =
      Number.isFinite(rawConf) && rawConf >= 0
        ? Math.min(1, rawConf / 100)
        : null;

    const key = `${pageNum}:${blockNum}:${parNum}:${lineNum}`;
    if (!linesByKey.has(key)) {
      linesByKey.set(key, {
        pageNumber: pageNum,
        words: [],
      });
    }
    linesByKey.get(key).words.push({
      text,
      left,
      top,
      width,
      height,
      confidence,
    });
  }

  const lines = [];
  for (const entry of linesByKey.values()) {
    const words = [...entry.words].sort((a, b) => a.left - b.left);
    if (words.length === 0) continue;

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    let confSum = 0;
    let confCount = 0;

    for (const word of words) {
      left = Math.min(left, word.left);
      top = Math.min(top, word.top);
      right = Math.max(right, word.left + word.width);
      bottom = Math.max(bottom, word.top + word.height);
      if (typeof word.confidence === "number") {
        confSum += word.confidence;
        confCount++;
      }
    }

    const confidence = confCount > 0 ? confSum / confCount : 0;
    lines.push({
      text: words.map((word) => word.text).join(" "),
      left,
      top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
      confidence,
      words,
    });
  }

  lines.sort((a, b) => {
    if (a.top !== b.top) return a.top - b.top;
    return a.left - b.left;
  });

  let totalConf = 0;
  let totalWords = 0;
  for (const line of lines) {
    for (const word of line.words) {
      if (typeof word.confidence === "number") {
        totalConf += word.confidence;
        totalWords++;
      }
    }
  }

  return {
    pageNumber,
    text: lines.map((line) => line.text).join("\n"),
    lines,
    confidence: totalWords > 0 ? totalConf / totalWords : 0,
    wordCount: totalWords,
  };
};

/**
 * Run Tesseract OCR on a single page image buffer.
 * Returns page-level OCR data including lines and word boxes.
 */
export const runOCRImage = async (imageBuffer, pageNumber = 1, options = {}) => {
  if (!imageBuffer || typeof imageBuffer.length !== "number" || imageBuffer.length === 0) {
    throw new OCRError("OCR_EMPTY_IMAGE", "OCR image buffer is empty");
  }

  const executable = resolveTesseractPath(options);
  if (!executable) {
    throw new OCRError(
      "OCR_UNAVAILABLE",
      "Tesseract executable was not found. Install Tesseract or set TESSERACT_PATH."
    );
  }

  const language = normalizeLanguage(options.language);
  const psm = normalizePsm(options.psm);
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const normalizedPageNumber =
    Number.isInteger(Number(pageNumber)) && Number(pageNumber) > 0
      ? Number(pageNumber)
      : 1;

  let tempDir = null;
  try {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
    const imagePath = path.join(tempDir, `page-${normalizedPageNumber}.png`);
    await fsp.writeFile(imagePath, imageBuffer);

    const args = [
      imagePath,
      "stdout",
      "-l",
      language,
      "--psm",
      String(psm),
      "tsv",
    ];

    const result = await runProcess(executable, args, { timeoutMs });
    const parsed = parseTesseractTSV(result.stdout, normalizedPageNumber);
    return {
      ...parsed,
      language,
      psm,
      engine: executable,
    };
  } catch (error) {
    if (error instanceof OCRError) throw error;
    throw new OCRError(
      "OCR_FAILED",
      error && error.message ? error.message : "OCR processing failed",
      error
    );
  } finally {
    if (tempDir) {
      try {
        await fsp.rm(tempDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup; never mask OCR result
      }
    }
  }
};

export const __testables = {
  findInPath,
  normalizePsm,
  normalizeTimeout,
  runProcess,
  TEMP_PREFIX,
};
