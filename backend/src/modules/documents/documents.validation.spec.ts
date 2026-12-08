import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SUPPORTED_EXTENSIONS,
  validateDocumentFile,
  validatePdfFile,
} from "./documents.validation.js";

const createMulterFile = (
  originalname: string,
  buffer: Buffer,
): Express.Multer.File => ({
  fieldname: "file",
  originalname,
  encoding: "7bit",
  mimetype: "application/octet-stream",
  size: buffer.length,
  buffer,
  stream: Readable.from(buffer),
  destination: "",
  filename: originalname,
  path: "",
});

const sha256Hex = (buffer: Buffer): string =>
  createHash("sha256").update(buffer).digest("hex");

describe("documents.validation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports expected SUPPORTED_EXTENSIONS mapping and validatePdfFile alias", () => {
    expect(SUPPORTED_EXTENSIONS).toEqual({
      ".pdf": "application/pdf",
      ".md": "text/markdown",
      ".markdown": "text/markdown",
      ".txt": "text/plain",
      ".log": "text/plain",
      ".json": "application/json",
      ".csv": "text/csv",
    });
    expect(validatePdfFile).toBe(validateDocumentFile);
  });

  describe("case-insensitive extension matching and hash/mimeType output", () => {
    const cases: Array<{
      filename: string;
      content: string;
      expectedMimeType: string;
    }> = [
      {
        filename: "report.PDF",
        content: "%PDF-1.7 sample pdf content",
        expectedMimeType: "application/pdf",
      },
      {
        filename: "README.MD",
        content: "# Heading\nSome markdown",
        expectedMimeType: "text/markdown",
      },
      {
        filename: "notes.Markdown",
        content: "## Notes",
        expectedMimeType: "text/markdown",
      },
      {
        filename: "summary.TXT",
        content: "Plain text content",
        expectedMimeType: "text/plain",
      },
      {
        filename: "app.LOG",
        content: "2026-01-01 INFO started",
        expectedMimeType: "text/plain",
      },
      {
        filename: "data.JSON",
        content: '{"ok":true}',
        expectedMimeType: "application/json",
      },
      {
        filename: "metrics.CSV",
        content: "col1,col2\n1,2",
        expectedMimeType: "text/csv",
      },
    ];

    it.each(cases)(
      "validates $filename and returns exact fileHash and mimeType",
      async ({ filename, content, expectedMimeType }) => {
        const buffer = Buffer.from(content, "utf-8");
        const file = createMulterFile(filename, buffer);

        const result = await validateDocumentFile(file);

        expect(result).toEqual({
          fileHash: sha256Hex(buffer),
          mimeType: expectedMimeType,
        });
      },
    );
  });

  describe("unsupported extensions", () => {
    it.each(["malware.exe", "document.docx", "noextension"])(
      "rejects %s with unsupported file format error",
      async (filename) => {
        const file = createMulterFile(filename, Buffer.from("some data"));

        await expect(validateDocumentFile(file)).rejects.toThrow(
          /^Unsupported file format\./,
        );
      },
    );
  });

  describe("PDF magic bytes validation", () => {
    it("accepts a buffer starting with %PDF-", async () => {
      const buffer = Buffer.from("%PDF-1.4\n1 0 obj\n", "ascii");
      const file = createMulterFile("valid.pdf", buffer);

      const result = await validateDocumentFile(file);

      expect(result).toEqual({
        fileHash: sha256Hex(buffer),
        mimeType: "application/pdf",
      });
    });

    it("rejects a PDF with an invalid header", async () => {
      const file = createMulterFile(
        "fake.pdf",
        Buffer.from("NOT_A_PDF_HEADER", "ascii"),
      );

      await expect(validateDocumentFile(file)).rejects.toThrow(
        "The uploaded file is not a valid PDF",
      );
    });

    it("rejects an empty PDF buffer", async () => {
      const file = createMulterFile("empty.pdf", Buffer.alloc(0));

      await expect(validateDocumentFile(file)).rejects.toThrow(
        "The uploaded file is not a valid PDF",
      );
    });
  });

  describe("text-based file validation", () => {
    it("rejects an empty text file", async () => {
      const file = createMulterFile("empty.txt", Buffer.alloc(0));

      await expect(validateDocumentFile(file)).rejects.toThrow(
        "The uploaded file is empty",
      );
    });

    it("rejects a whitespace-only markdown file", async () => {
      const file = createMulterFile(
        "blank.md",
        Buffer.from("   \n\t\r\n  ", "utf-8"),
      );

      await expect(validateDocumentFile(file)).rejects.toThrow(
        "The uploaded file is empty",
      );
    });
  });

  describe("JSON validation", () => {
    it("accepts valid JSON", async () => {
      const buffer = Buffer.from('{"items":[1,2,3]}', "utf-8");
      const file = createMulterFile("valid.json", buffer);

      const result = await validateDocumentFile(file);

      expect(result).toEqual({
        fileHash: sha256Hex(buffer),
        mimeType: "application/json",
      });
    });

    it("rejects malformed JSON syntax", async () => {
      const file = createMulterFile(
        "broken.json",
        Buffer.from('{"items": [1, 2,', "utf-8"),
      );

      await expect(validateDocumentFile(file)).rejects.toThrow(
        "The uploaded JSON file contains invalid syntax",
      );
    });
  });
});
