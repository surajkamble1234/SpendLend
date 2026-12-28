import test from "node:test";
import assert from "node:assert/strict";

import { isSupportedImportFile } from "./importFileValidation.js";

test("accepts CSV files with CSV and Windows Excel MIME types", () => {
  assert.equal(isSupportedImportFile({ name: "statement.csv", type: "text/csv" }), true);
  assert.equal(
    isSupportedImportFile({ name: "statement.CSV", type: "application/vnd.ms-excel" }),
    true
  );
  assert.equal(
    isSupportedImportFile({ name: "statement.csv", type: "application/csv" }),
    true
  );
});

test("accepts PDF files with the PDF MIME type", () => {
  assert.equal(
    isSupportedImportFile({ name: "statement.pdf", type: "application/pdf" }),
    true
  );
});

test("rejects unsupported extensions and mismatched MIME types", () => {
  assert.equal(isSupportedImportFile(null), false);
  assert.equal(isSupportedImportFile({ name: "statement.txt", type: "text/plain" }), false);
  assert.equal(isSupportedImportFile({ name: "statement.csv", type: "application/pdf" }), false);
  assert.equal(isSupportedImportFile({ name: "statement.pdf", type: "text/csv" }), false);
  assert.equal(isSupportedImportFile({ name: "statement.csv", type: "" }), false);
});
