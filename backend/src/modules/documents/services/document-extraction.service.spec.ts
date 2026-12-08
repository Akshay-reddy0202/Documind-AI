import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { constructorSpy, getTextMock, destroyMock } = vi.hoisted(() => ({
  constructorSpy: vi.fn<(options: { data: Buffer }) => void>(),
  getTextMock:
    vi.fn<() => Promise<{ pages: Array<{ num: number; text: string }> }>>(),
  destroyMock: vi.fn<() => Promise<void>>(),
}));

vi.mock("pdf-parse", () => ({
  PDFParse: class MockPDFParse {
    constructor(options: { data: Buffer }) {
      constructorSpy(options);
    }

    getText(): Promise<{ pages: Array<{ num: number; text: string }> }> {
      return getTextMock();
    }

    destroy(): Promise<void> {
      return destroyMock();
    }
  },
}));

import {
  extractDocumentPages,
  extractPdfPages,
  extractTextPages,
} from "./document-extraction.service.js";

describe("document-extraction.service", () => {
  beforeEach(() => {
    constructorSpy.mockClear();
    getTextMock.mockReset();
    destroyMock.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("extractPdfPages", () => {
    it("returns trimmed pages and calls destroy() in finally", async () => {
      const pdfBuffer = Buffer.from("%PDF-1.4 mock");
      getTextMock.mockResolvedValue({
        pages: [
          { num: 1, text: "  Page one content \n" },
          { num: 2, text: "\tPage two content  " },
        ],
      });

      const pages = await extractPdfPages(pdfBuffer);

      expect(constructorSpy).toHaveBeenCalledWith({ data: pdfBuffer });
      expect(getTextMock).toHaveBeenCalledTimes(1);
      expect(destroyMock).toHaveBeenCalledTimes(1);
      expect(pages).toEqual([
        { pageNumber: 1, text: "Page one content" },
        { pageNumber: 2, text: "Page two content" },
      ]);
    });

    it("calls destroy() even when getText() rejects", async () => {
      const pdfBuffer = Buffer.from("%PDF-1.4 broken");
      getTextMock.mockRejectedValue(new Error("Corrupt PDF stream"));

      await expect(extractPdfPages(pdfBuffer)).rejects.toThrow(
        "Corrupt PDF stream",
      );
      expect(destroyMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("extractTextPages", () => {
    it("returns [] for empty or whitespace-only buffers", () => {
      expect(extractTextPages(Buffer.alloc(0))).toEqual([]);
      expect(extractTextPages(Buffer.from("   \r\n\t  ", "utf-8"))).toEqual(
        [],
      );
    });

    it("splits by form-feed (\\f) and filters out empty pages", () => {
      const text = "  First page  \f\n   \n\fSecond page\f\f  Third page  ";
      const pages = extractTextPages(Buffer.from(text, "utf-8"));

      expect(pages).toEqual([
        { pageNumber: 1, text: "First page" },
        { pageNumber: 2, text: "Second page" },
        { pageNumber: 3, text: "Third page" },
      ]);
    });

    it("groups lines into pages using custom charsPerPage and flushes trailing lines", () => {
      // Each line is 5 chars ("aaaaa"), +1 newline = 6 chars per line.
      // With charsPerPage = 12:
      // line 1: currentLength = 6 <= 12 -> pushed
      // line 2: 6 + 5 + 1 = 12 <= 12 -> pushed (currentLength = 12)
      // line 3: 12 + 5 + 1 = 18 > 12 -> flushes page 1, starts page 2 with line 3 (currentLength = 5)
      // line 4: 5 + 5 + 1 = 11 <= 12 -> pushed, then flushed as trailing page 2
      const content = ["aaaaa", "bbbbb", "ccccc", "ddddd"].join("\n");
      const pages = extractTextPages(Buffer.from(content, "utf-8"), 12);

      expect(pages).toEqual([
        { pageNumber: 1, text: "aaaaa\nbbbbb" },
        { pageNumber: 2, text: "ccccc\nddddd" },
      ]);
    });

    it("keeps a single long line exceeding charsPerPage on its own page without splitting", () => {
      const longLine = "X".repeat(50);
      const content = `${longLine}\nshort`;
      const pages = extractTextPages(Buffer.from(content, "utf-8"), 20);

      expect(pages).toEqual([
        { pageNumber: 1, text: longLine },
        { pageNumber: 2, text: "short" },
      ]);
    });

    it("uses default charsPerPage = 2500", () => {
      const line1 = "A".repeat(1500);
      const line2 = "B".repeat(1500);
      const content = `${line1}\n${line2}`;
      const pages = extractTextPages(Buffer.from(content, "utf-8"));

      expect(pages).toEqual([
        { pageNumber: 1, text: line1 },
        { pageNumber: 2, text: line2 },
      ]);
    });
  });

  describe("extractDocumentPages", () => {
    it.each(["report.pdf", "REPORT.PDF"])(
      "routes %s to extractPdfPages",
      async (fileName) => {
        const buffer = Buffer.from("%PDF-1.5");
        getTextMock.mockResolvedValue({
          pages: [{ num: 1, text: "PDF body" }],
        });

        const pages = await extractDocumentPages(buffer, fileName);

        expect(constructorSpy).toHaveBeenCalledWith({ data: buffer });
        expect(pages).toEqual([{ pageNumber: 1, text: "PDF body" }]);
      },
    );

    it.each(["notes.md", "readme.txt", "server.log"])(
      "routes %s to extractTextPages",
      async (fileName) => {
        const buffer = Buffer.from("Line 1\nLine 2", "utf-8");

        const pages = await extractDocumentPages(buffer, fileName);

        expect(constructorSpy).not.toHaveBeenCalled();
        expect(pages).toEqual([{ pageNumber: 1, text: "Line 1\nLine 2" }]);
      },
    );
  });
});
