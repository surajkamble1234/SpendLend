// PDF page renderer for OCR
// Uses pdfjs-dist with the Node-compatible @napi-rs/canvas backend.
// Renders pages individually as PNG buffers and yields them in page order.

let pdfjsModulePromise = null;
let canvasModulePromise = null;

const loadPdfjs = async () => {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import("pdfjs-dist/legacy/build/pdf.mjs");
  }
  try {
    return await pdfjsModulePromise;
  } catch (error) {
    pdfjsModulePromise = null;
    throw new PDFRenderError(
      "PDF_RENDER_UNAVAILABLE",
      error && error.message
        ? `PDF rendering library unavailable: ${error.message}`
        : "PDF rendering library unavailable"
    );
  }
};

const loadCanvas = async () => {
  if (!canvasModulePromise) {
    canvasModulePromise = import("@napi-rs/canvas");
  }
  try {
    const mod = await canvasModulePromise;
    return mod.createCanvas || (mod.default && mod.default.createCanvas);
  } catch (error) {
    canvasModulePromise = null;
    throw new PDFRenderError(
      "PDF_RENDER_UNAVAILABLE",
      error && error.message
        ? `Canvas library unavailable: ${error.message}`
        : "Canvas library unavailable"
    );
  }
};

const DEFAULT_RENDER_SCALE = 2;
const MIN_RENDER_SCALE = 0.5;
const MAX_RENDER_SCALE = 4;
const MAX_CANVAS_PIXELS = 30_000_000;
const DEFAULT_TIMEOUT_MS = 30_000;

export class PDFRenderError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "PDFRenderError";
    this.code = code;
  }
}

const withTimeout = (promise, timeoutMs, code, message) =>
  new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new PDFRenderError(code, message || code));
    }, timeoutMs);

    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    );
  });

const normalizeScale = (scale) => {
  const value = Number(scale);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_RENDER_SCALE;
  return Math.min(MAX_RENDER_SCALE, Math.max(MIN_RENDER_SCALE, value));
};

const normalizeTimeout = (timeoutMs) => {
  const value = Number(timeoutMs);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_MS;
  return value;
};

/**
 * Read per-page text and dimensions in actual PDF page order.
 * Used to restore deterministic page ordering after the legacy pdf-parser
 * callback (which appends pages as async work completes).
 */
export async function getPDFPageTextInfo(buffer, options = {}) {
  if (!buffer || typeof buffer.length !== "number" || buffer.length === 0) {
    throw new PDFRenderError("EMPTY_PDF", "Cannot inspect an empty PDF buffer");
  }

  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const pdfjsLib = await loadPdfjs();
  const data = new Uint8Array(buffer.length);
  data.set(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    disableWorker: true,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  let doc;
  try {
    doc = await withTimeout(
      loadingTask.promise,
      timeoutMs,
      "PDF_RENDER_TIMEOUT",
      "Timed out while opening PDF"
    );
  } catch (error) {
    try {
      await loadingTask.destroy();
    } catch {
      // ignore cleanup error
    }
    if (error instanceof PDFRenderError) throw error;
    throw new PDFRenderError(
      "PDF_RENDER_FAILED",
      error && error.message ? error.message : "Failed to open PDF"
    );
  }

  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await withTimeout(
        doc.getPage(pageNumber),
        timeoutMs,
        "PDF_RENDER_TIMEOUT",
        `Timed out loading page ${pageNumber}`
      );
      try {
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await withTimeout(
          page.getTextContent(),
          timeoutMs,
          "PDF_RENDER_TIMEOUT",
          `Timed out extracting page ${pageNumber}`
        );
        const text = (textContent.items || [])
          .map((item) => (typeof item.str === "string" ? item.str : ""))
          .join("");
        pages.push({
          pageNumber,
          width: viewport.width,
          height: viewport.height,
          text,
          normalizedText: text.replace(/\s+/g, ""),
          hasText: text.replace(/\s+/g, "").length > 0,
        });
      } finally {
        if (typeof page.cleanup === "function") {
          try {
            page.cleanup();
          } catch {
            // ignore cleanup error
          }
        }
      }
    }
  } finally {
    try {
      await doc.destroy();
    } catch {
      // ignore cleanup error
    }
  }

  return pages;
}

/**
 * Render selected PDF pages one at a time.
 *
 * Yields page entries in ascending pageNumber order:
 *   { pageNumber, ok: true, width, height, buffer, pdfWidth, pdfHeight, scale, mimeType }
 *   { pageNumber, ok: false, error, message }
 *
 * Only one page canvas is alive at a time. Callers should process each yielded
 * image (e.g. OCR it) before requesting the next page.
 */
export async function* renderPDFPages(buffer, options = {}) {
  if (!buffer || typeof buffer.length !== "number" || buffer.length === 0) {
    throw new PDFRenderError("EMPTY_PDF", "Cannot render an empty PDF buffer");
  }

  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const requestedPages =
    Array.isArray(options.pageNumbers) && options.pageNumbers.length > 0
      ? [...new Set(options.pageNumbers.map(Number))]
          .filter((n) => Number.isInteger(n) && n > 0)
          .sort((a, b) => a - b)
      : null;

  const pdfjsLib = await loadPdfjs();
  const createCanvas = await loadCanvas();

  // pdfjs may detach the passed buffer; always give it an isolated copy.
  const data = new Uint8Array(buffer.length);
  data.set(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    disableWorker: true,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  let doc;
  try {
    doc = await withTimeout(
      loadingTask.promise,
      timeoutMs,
      "PDF_RENDER_TIMEOUT",
      "Timed out while opening PDF for rendering"
    );
  } catch (error) {
    try {
      await loadingTask.destroy();
    } catch {
      // ignore cleanup error
    }
    if (error instanceof PDFRenderError) throw error;
    throw new PDFRenderError(
      "PDF_RENDER_FAILED",
      error && error.message ? error.message : "Failed to open PDF for rendering"
    );
  }

  try {
    const totalPages = doc.numPages;
    const pagesToRender = requestedPages
      ? requestedPages.filter((pageNumber) => pageNumber <= totalPages)
      : Array.from({ length: totalPages }, (_, i) => i + 1);

    for (const pageNumber of pagesToRender) {
      let page = null;
      let canvas = null;

      try {
        page = await withTimeout(
          doc.getPage(pageNumber),
          timeoutMs,
          "PDF_RENDER_TIMEOUT",
          `Timed out loading page ${pageNumber}`
        );

        const baseViewport = page.getViewport({ scale: 1 });
        let scale = normalizeScale(options.scale);

        let width = Math.ceil(baseViewport.width * scale);
        let height = Math.ceil(baseViewport.height * scale);
        const pixelCount = width * height;

        if (pixelCount > MAX_CANVAS_PIXELS) {
          scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixelCount);
        }

        const viewport = page.getViewport({ scale });
        width = Math.max(1, Math.ceil(viewport.width));
        height = Math.max(1, Math.ceil(viewport.height));

        canvas = createCanvas(width, height);
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);

        await withTimeout(
          page.render({ canvasContext: context, viewport, canvas }).promise,
          timeoutMs,
          "PDF_RENDER_TIMEOUT",
          `Timed out rendering page ${pageNumber}`
        );

        const png = canvas.toBuffer("image/png");
        canvas.width = 0;
        canvas.height = 0;
        canvas = null;

        yield {
          pageNumber,
          ok: true,
          width,
          height,
          buffer: png,
          pdfWidth: baseViewport.width,
          pdfHeight: baseViewport.height,
          scale,
          mimeType: "image/png",
        };
      } catch (error) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        const code =
          error instanceof PDFRenderError && error.code
            ? error.code
            : "PDF_RENDER_FAILED";
        yield {
          pageNumber,
          ok: false,
          error: code,
          message:
            error && error.message
              ? error.message
              : `Failed to render page ${pageNumber}`,
        };
      } finally {
        if (page && typeof page.cleanup === "function") {
          try {
            page.cleanup();
          } catch {
            // ignore cleanup error
          }
        }
      }
    }
  } finally {
    try {
      await doc.destroy();
    } catch {
      // ignore cleanup error
    }
  }
}
