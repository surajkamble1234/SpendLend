import multer from "multer";
import { parseXLSXBuffer } from "../utils/xlsxParser.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = [
  "text/csv",
  "application/csv",
  "text/plain",
  "application/pdf",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

// Memory storage keeps the uploaded file in RAM as a Buffer.
// No temporary file is written to disk, so there is nothing to clean up
// and no risk of temp-file leakage or path traversal.
const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  // Accept file based on extension as preliminary check.
  // Content validation (signature detection) is performed later by the
  // import controller using the in-memory buffer.
  const ext = file.originalname.toLowerCase().endsWith(".csv") ||
    file.originalname.toLowerCase().endsWith(".xls") ||
    file.originalname.toLowerCase().endsWith(".xlsx") ||
    file.originalname.toLowerCase().endsWith(".pdf");

  // MIME type as a preliminary check — we never trust MIME type alone.
  const mime = ALLOWED_MIME_TYPES.includes(file.mimetype);

  if (!ext || !mime) {
    return cb(new Error("INVALID_FILE_TYPE"), false);
  }

  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1, // exactly one file
    fields: 10,
    parts: 20,
    fieldSize: 64 * 1024,
  },
});

// Middleware that accepts exactly one file under the field name "file".
// It also converts Multer errors into structured HTTP errors.
// Content signature validation is performed in the import controller.
export const csvUploadMiddleware = (req, res, next) => {
  const singleUpload = upload.single("file");

  singleUpload(req, res, (uploadError) => {
    if (uploadError) {
      // Multer error codes:
      //   LIMIT_FILE_SIZE   -> file too large
      //   LIMIT_FILE_COUNT  -> too many files
      //   LIMIT_UNEXPECTED_FILE -> wrong field name
      //   LIMIT_PART_COUNT  -> too many parts
      if (uploadError.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          error: "FILE_TOO_LARGE",
          message: "File exceeds the 5 MB size limit.",
        });
      }
      if (
        uploadError.code === "LIMIT_FILE_COUNT" ||
        uploadError.code === "LIMIT_UNEXPECTED_FILE" ||
        uploadError.code === "LIMIT_PART_COUNT" ||
        uploadError.code === "LIMIT_FIELD_COUNT" ||
        uploadError.code === "LIMIT_FIELD_VALUE"
      ) {
        return res.status(400).json({
          success: false,
          error: "INVALID_UPLOAD",
          message: "Upload exactly one file with no extra form fields.",
        });
      }
      if (uploadError.message === "INVALID_FILE_TYPE") {
        return res.status(400).json({
          success: false,
          error: "INVALID_FILE_TYPE",
          message: "Only .csv, .xls, .xlsx, and .pdf files are accepted.",
        });
      }

      return res.status(400).json({
        success: false,
        error: "UPLOAD_ERROR",
        message: "Failed to process the uploaded file.",
      });
    }

    // Reject missing file explicitly.
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "MISSING_FILE",
        message: "No file was uploaded. Provide the file under the 'file' field.",
      });
    }

    next();
  });
};

export { MAX_FILE_SIZE };