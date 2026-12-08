import { describe, expect, it } from "vitest";
import { chunkPages, splitRecursively } from "./chunking.service.js";
import type { ExtractedPage, TextChunk } from "./chunking.types.js";

describe("chunking.service", () => {
  describe("splitRecursively", () => {
    it("returns an empty array for an empty string", () => {
      expect(splitRecursively("")).toEqual([]);
      expect(splitRecursively("", 10, ["\n"])).toEqual([]);
    });

    it("returns [text] when text length is less than chunkSize", () => {
      const text = "Short paragraph.";
      expect(splitRecursively(text)).toEqual([text]);
      expect(splitRecursively("abc", 10)).toEqual(["abc"]);
    });

    it("returns [text] at the exact boundary when text.length === chunkSize", () => {
      const exactDefault = "a".repeat(1000);
      expect(splitRecursively(exactDefault)).toEqual([exactDefault]);

      const exactCustom = "1234567890";
      expect(splitRecursively(exactCustom, 10)).toEqual([exactCustom]);
    });

    it("prioritizes separators in order \\n\\n -> \\n -> '. ' -> ' ' and re-attaches chosen separator to non-final pieces", () => {
      // Highest priority present: "\n\n" over "\n", ". ", " "
      const textWithParagraph = "AA\n\nBB\nCC. DD EE";
      expect(splitRecursively(textWithParagraph, 15)).toEqual([
        "AA\n\n",
        "BB\nCC. DD EE",
      ]);

      // Next priority: "\n" over ". ", " "
      const textWithNewline = "AAA\nBBB. C D";
      expect(splitRecursively(textWithNewline, 10)).toEqual([
        "AAA\n",
        "BBB. C D",
      ]);

      // Next priority: ". " over " "
      const textWithSentence = "AAAA. BBB CC";
      expect(splitRecursively(textWithSentence, 10)).toEqual([
        "AAAA. ",
        "BBB CC",
      ]);

      // Lowest default priority: " "
      const textWithSpace = "AAAAA BBBBB";
      expect(splitRecursively(textWithSpace, 10)).toEqual([
        "AAAAA ",
        "BBBBB",
      ]);
    });

    it("falls back to character slicing when no separator matches or separators array is empty", () => {
      const continuous = "abcdefghij";
      expect(splitRecursively(continuous, 4)).toEqual(["abcd", "efgh", "ij"]);

      const withSpacesButNoSeparators = "ab cd ef";
      expect(splitRecursively(withSpacesButNoSeparators, 3, [])).toEqual([
        "ab ",
        "cd ",
        "ef",
      ]);
    });

    it("preserves all characters across splits (result.join('') === input)", () => {
      const inputs = [
        "First paragraph.\n\nSecond paragraph with\nmultiple lines. And sentences. And words.",
        "   leading and trailing spaces   ",
        "NoSeparatorsAtAll1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        "One\n\nTwo\nThree. Four Five Six Seven Eight Nine Ten",
      ];

      for (const input of inputs) {
        const chunks = splitRecursively(input, 12);
        expect(chunks.join("")).toBe(input);
      }
    });

    it("supports custom chunkSize and custom separators", () => {
      const pipeText = "a|b|c|d";
      expect(splitRecursively(pipeText, 3, ["|"])).toEqual(["a|", "b|", "c|d"]);

      const multiSep = "x::y;z::w";
      expect(splitRecursively(multiSep, 5, ["::", ";"])).toEqual([
        "x::",
        "y;z::",
        "w",
      ]);
    });

    it("preserves leading and trailing whitespace", () => {
      expect(splitRecursively("  hello  ", 20)).toEqual(["  hello  "]);

      const result = splitRecursively("  alpha beta  ", 8);
      expect(result).toEqual(["  alpha ", "beta  "]);
      expect(result.join("")).toBe("  alpha beta  ");
    });

    it("recurses into nextSeparators when a single piece exceeds chunkSize and current is empty", () => {
      const text = "AAAA BBB CC\nDD";
      // First piece with sep is "AAAA BBB CC\n" (length 12 > 8) while current is ""
      const result = splitRecursively(text, 8);
      expect(result).toEqual(["AAAA ", "BBB CC\n", "DD"]);
      expect(result.join("")).toBe(text);

      // When "\n\n" triggers recursion into "\n", the trailing "\n" becomes its own chunk after recursion resets current
      const paragraphText = "AAAA BBB CC\n\nDD";
      expect(splitRecursively(paragraphText, 8)).toEqual([
        "AAAA ",
        "BBB CC\n",
        "\n",
        "DD",
      ]);
      expect(splitRecursively(paragraphText, 8).join("")).toBe(paragraphText);
    });

    it("flushes current before recursing into nextSeparators when a subsequent piece exceeds chunkSize", () => {
      const text = "AA\nBBBBBB CCCC\nDD";
      // "AA\n" (3) fits in current; next piece "BBBBBB CCCC\n" (12 > 10) flushes current first
      const result = splitRecursively(text, 10);
      expect(result).toEqual(["AA\n", "BBBBBB ", "CCCC\n", "DD"]);
      expect(result.join("")).toBe(text);

      const paragraphText = "AA\n\nBBBBBB CCCC\n\nDD";
      expect(splitRecursively(paragraphText, 10)).toEqual([
        "AA\n\n",
        "BBBBBB ",
        "CCCC\n",
        "\n",
        "DD",
      ]);
      expect(splitRecursively(paragraphText, 10).join("")).toBe(paragraphText);
    });

    it("flushes current when current + pieceWithSep > chunkSize and pieceWithSep <= chunkSize", () => {
      const text = "12345 67890 abc";
      // "12345 " (6) + "67890 " (6) = 12 > 10, each piece <= 10
      expect(splitRecursively(text, 10)).toEqual(["12345 ", "67890 abc"]);
    });
  });

  describe("chunkPages", () => {
    it("returns an empty array when pages is empty", () => {
      const pages: ExtractedPage[] = [];
      expect(chunkPages(pages)).toEqual([]);
    });

    it("skips empty-text and whitespace-only pages and handles mixed empty and non-empty pages", () => {
      expect(
        chunkPages([
          { pageNumber: 1, text: "" },
          { pageNumber: 2, text: "   \n\t  " },
        ]),
      ).toEqual([]);

      const mixed: ExtractedPage[] = [
        { pageNumber: 1, text: "" },
        { pageNumber: 2, text: "Content on page two." },
        { pageNumber: 3, text: "" },
        { pageNumber: 4, text: "Content on page four." },
      ];

      const result = chunkPages(mixed, 25, 5);
      expect(result).toEqual<TextChunk[]>([
        { content: "Content on page two.", pageNumber: 2, chunkIndex: 0 },
        { content: "Content on page four.", pageNumber: 4, chunkIndex: 1 },
      ]);
    });

    it("returns one trimmed chunk with exact pageNumber and chunkIndex 0 for a single short page", () => {
      const pages: ExtractedPage[] = [
        { pageNumber: 7, text: "  \n  Single short page content. \t " },
      ];

      expect(chunkPages(pages)).toEqual<TextChunk[]>([
        {
          content: "Single short page content.",
          pageNumber: 7,
          chunkIndex: 0,
        },
      ]);
    });

    it("maintains multi-page continuity, tracks origin pageNumber of first fragment, assigns sequential chunkIndex, and creates overlap windows", () => {
      // chunkSize = 20, chunkOverlap = 10 => fragment max size = 10
      // Page 1 splits into: ["AAAA BBBB ", "CCCC "] (lengths 10, 5)
      // Page 2 splits into: ["DDDD EEEE ", "FFFF "] (lengths 10, 5)
      // Page 3 splits into: ["GGGG"] (length 4)
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "AAAA BBBB CCCC " },
        { pageNumber: 2, text: "DDDD EEEE FFFF " },
        { pageNumber: 3, text: "GGGG" },
      ];

      const result = chunkPages(pages, 20, 10);

      expect(result).toEqual<TextChunk[]>([
        {
          content: "AAAA BBBB CCCC",
          pageNumber: 1,
          chunkIndex: 0,
        },
        {
          // Overlaps trailing fragment "CCCC " (len 5 <= 10) from chunk 0
          content: "CCCC DDDD EEEE FFFF",
          pageNumber: 1,
          chunkIndex: 1,
        },
        {
          // Overlaps trailing fragment "FFFF " (len 5 <= 10) from page 2, spans onto page 3
          content: "FFFF GGGG",
          pageNumber: 2,
          chunkIndex: 2,
        },
      ]);
    });

    it("terminates cleanly without an infinite loop when j === fragments.length && i === nextIndex", () => {
      // chunkSize = 15, chunkOverlap = 6 => fragment max size = 9
      // Page 1 splits into: ["1111 ", "2222 "] (5, 5)
      // Page 2 splits into: ["3333"] (4)
      // Single window [0..3) reaches j = 3 === fragments.length;
      // nextIndex is 2 ("3333" len 4 <= 6), so i becomes 2 === nextIndex and loop breaks.
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "1111 2222 " },
        { pageNumber: 2, text: "3333" },
      ];

      const result = chunkPages(pages, 15, 6);

      expect(result).toEqual<TextChunk[]>([
        {
          content: "1111 2222 3333",
          pageNumber: 1,
          chunkIndex: 0,
        },
      ]);
    });

    it("falls back to i = j when only a single fragment fits in [i, j) (nextIndex >= j)", () => {
      // chunkSize = 10, chunkOverlap = 2 => fragment max size = 8
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "12345678" },
        { pageNumber: 2, text: "ABCDEFGH" },
      ];

      const result = chunkPages(pages, 10, 2);

      expect(result).toEqual<TextChunk[]>([
        { content: "12345678", pageNumber: 1, chunkIndex: 0 },
        { content: "ABCDEFGH", pageNumber: 2, chunkIndex: 1 },
      ]);
    });

    it("falls back to i = j when a fragment exceeds chunkOverlap and reaches the end (nextIndex === -1)", () => {
      // chunkSize = 10, chunkOverlap = 2 => fragment max size = 8
      // f[0] = "AA" (2), f[1] = "BBBBBBBB" (8 > overlap 2)
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "AA" },
        { pageNumber: 2, text: "BBBBBBBB" },
      ];

      const result = chunkPages(pages, 10, 2);

      expect(result).toEqual<TextChunk[]>([
        { content: "AABBBBBBBB", pageNumber: 1, chunkIndex: 0 },
      ]);
    });

    it("falls back to i = j when a trailing fragment in [i, j) exceeds chunkOverlap and more fragments follow (nextIndex === j)", () => {
      // chunkSize = 10, chunkOverlap = 2 => fragment max size = 8
      // f[0] = "AA" (2), f[1] = "BBBBBBBB" (8 > overlap 2), f[2] = "CCCC" (4)
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "AA" },
        { pageNumber: 2, text: "BBBBBBBB" },
        { pageNumber: 3, text: "CCCC" },
      ];

      const result = chunkPages(pages, 10, 2);

      expect(result).toEqual<TextChunk[]>([
        { content: "AABBBBBBBB", pageNumber: 1, chunkIndex: 0 },
        { content: "CCCC", pageNumber: 3, chunkIndex: 1 },
      ]);
    });

    it("trims chunk content and skips whitespace-only fragment windows without advancing chunkIndex", () => {
      // chunkSize = 10, chunkOverlap = 2 => fragment max size = 8
      // f[0] = "        " (8 spaces, cannot combine with f[1] "  Hello  " len 9), skipped window
      // f[1] = "  Hello  " (len 9 -> split into "  Hello " (8) and " " (1))
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "        " },
        { pageNumber: 2, text: "  Hello  " },
      ];

      const result = chunkPages(pages, 10, 2);

      expect(result).toEqual<TextChunk[]>([
        { content: "Hello", pageNumber: 2, chunkIndex: 0 },
      ]);
    });
  });
});
