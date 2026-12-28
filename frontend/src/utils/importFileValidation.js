const CSV_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "text/plain",
  "application/vnd.ms-excel",
]);

const PDF_MIME_TYPES = new Set(["application/pdf"]);

export function isSupportedImportFile(file) {
  if (!file || typeof file.name !== "string") {
    return false;
  }

  const lowerName = file.name.toLowerCase();
  const mime = typeof file.type === "string" ? file.type.toLowerCase() : "";

  if (lowerName.endsWith(".csv")) {
    return CSV_MIME_TYPES.has(mime);
  }
  if (lowerName.endsWith(".pdf")) {
    return PDF_MIME_TYPES.has(mime);
  }
  return false;
}
