import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { ConversationHistoryMessage } from "../chat.types.js";

vi.mock("../../../config/prisma.js", () => ({
  prisma: {},
}));

import { ConversationRepository } from "./conversation.repository.js";

function createMockPrisma() {
  return {
    conversation: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    message: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
  };
}

type MockPrismaClient = ReturnType<typeof createMockPrisma>;

interface ConversationRecord {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

describe("ConversationRepository", () => {
  let mockPrisma: MockPrismaClient;
  let repository: ConversationRepository;

  beforeEach(() => {
    mockPrisma = createMockPrisma();
    repository = new ConversationRepository(
      mockPrisma as unknown as PrismaClient,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("createConversation", () => {
    it("creates a conversation with default title 'New Chat' and returns it", async () => {
      const now = new Date("2026-01-01T00:00:00.000Z");
      const created: ConversationRecord = {
        id: "conv-1",
        title: "New Chat",
        createdAt: now,
        updatedAt: now,
      };
      mockPrisma.conversation.create.mockResolvedValue(created);

      const result = await repository.createConversation();

      expect(mockPrisma.conversation.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.conversation.create).toHaveBeenCalledWith({
        data: {
          title: "New Chat",
        },
      });
      expect(result).toEqual(created);
    });
  });

  describe("saveMessage", () => {
    it("saves a USER message and returns the created record", async () => {
      const now = new Date("2026-01-01T00:01:00.000Z");
      const saved: ConversationHistoryMessage = {
        id: "msg-1",
        conversationId: "conv-1",
        role: "USER",
        content: "What is in the report?",
        createdAt: now,
      };
      mockPrisma.message.create.mockResolvedValue(saved);

      const result = await repository.saveMessage(
        "conv-1",
        "USER",
        "What is in the report?",
      );

      expect(mockPrisma.message.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.message.create).toHaveBeenCalledWith({
        data: {
          conversationId: "conv-1",
          role: "USER",
          content: "What is in the report?",
        },
      });
      expect(result).toEqual(saved);
    });

    it("saves an ASSISTANT message and returns the created record", async () => {
      const now = new Date("2026-01-01T00:02:00.000Z");
      const saved: ConversationHistoryMessage = {
        id: "msg-2",
        conversationId: "conv-1",
        role: "ASSISTANT",
        content: "Here is the summary.",
        createdAt: now,
      };
      mockPrisma.message.create.mockResolvedValue(saved);

      const result = await repository.saveMessage(
        "conv-1",
        "ASSISTANT",
        "Here is the summary.",
      );

      expect(mockPrisma.message.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.message.create).toHaveBeenCalledWith({
        data: {
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: "Here is the summary.",
        },
      });
      expect(result).toEqual(saved);
    });
  });

  describe("getConversationMessages", () => {
    it("queries messages ordered ascending by createdAt and returns them", async () => {
      const messages: ConversationHistoryMessage[] = [
        {
          id: "msg-1",
          conversationId: "conv-1",
          role: "USER",
          content: "Hi",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          id: "msg-2",
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: "Hello",
          createdAt: new Date("2026-01-01T00:00:05.000Z"),
        },
      ];
      mockPrisma.message.findMany.mockResolvedValue(messages);

      const result = await repository.getConversationMessages("conv-1");

      expect(mockPrisma.message.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.message.findMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-1" },
        orderBy: { createdAt: "asc" },
      });
      expect(result).toEqual(messages);
    });

    it("returns an empty array when the conversation has no messages", async () => {
      mockPrisma.message.findMany.mockResolvedValue([]);

      const result = await repository.getConversationMessages("conv-empty");

      expect(mockPrisma.message.findMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-empty" },
        orderBy: { createdAt: "asc" },
      });
      expect(result).toEqual([]);
    });
  });

  describe("getRecentConversationTurns", () => {
    it("uses default turnLimit=2 (take: 4), reverses descending rows to chronological order, and maps only role and content", async () => {
      const descendingRows: ConversationHistoryMessage[] = [
        {
          id: "msg-4",
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: "Second answer",
          createdAt: new Date("2026-01-01T00:04:00.000Z"),
        },
        {
          id: "msg-3",
          conversationId: "conv-1",
          role: "USER",
          content: "Second question",
          createdAt: new Date("2026-01-01T00:03:00.000Z"),
        },
        {
          id: "msg-2",
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: "First answer",
          createdAt: new Date("2026-01-01T00:02:00.000Z"),
        },
        {
          id: "msg-1",
          conversationId: "conv-1",
          role: "USER",
          content: "First question",
          createdAt: new Date("2026-01-01T00:01:00.000Z"),
        },
      ];
      mockPrisma.message.findMany.mockResolvedValue(descendingRows);

      const result = await repository.getRecentConversationTurns("conv-1");

      expect(mockPrisma.message.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.message.findMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-1" },
        orderBy: { createdAt: "desc" },
        take: 4,
      });
      expect(result).toEqual([
        { role: "USER", content: "First question" },
        { role: "ASSISTANT", content: "First answer" },
        { role: "USER", content: "Second question" },
        { role: "ASSISTANT", content: "Second answer" },
      ]);
      for (const turn of result) {
        expect(Object.keys(turn)).toEqual(["role", "content"]);
      }
    });

    it("supports a custom turnLimit (e.g. 3 -> take: 6)", async () => {
      mockPrisma.message.findMany.mockResolvedValue([]);

      const result = await repository.getRecentConversationTurns("conv-1", 3);

      expect(mockPrisma.message.findMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-1" },
        orderBy: { createdAt: "desc" },
        take: 6,
      });
      expect(result).toEqual([]);
    });

    it("preserves content of exactly 1000 chars without ellipsis and truncates content > 1000 chars", async () => {
      const exact1000 = "a".repeat(1000);
      const over1000 = "b".repeat(1001);
      const rows: ConversationHistoryMessage[] = [
        {
          id: "msg-2",
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: over1000,
          createdAt: new Date("2026-01-01T00:02:00.000Z"),
        },
        {
          id: "msg-1",
          conversationId: "conv-1",
          role: "USER",
          content: exact1000,
          createdAt: new Date("2026-01-01T00:01:00.000Z"),
        },
      ];
      mockPrisma.message.findMany.mockResolvedValue(rows);

      const result = await repository.getRecentConversationTurns("conv-1");

      expect(result).toEqual([
        { role: "USER", content: exact1000 },
        { role: "ASSISTANT", content: `${"b".repeat(1000)}...` },
      ]);
      expect(result[0]?.content).toHaveLength(1000);
      expect(result[1]?.content).toHaveLength(1003);
    });
  });

  describe("getConversationById", () => {
    it("returns the conversation when found", async () => {
      const now = new Date("2026-01-01T00:00:00.000Z");
      const conversation: ConversationRecord = {
        id: "conv-1",
        title: "Audit Review",
        createdAt: now,
        updatedAt: now,
      };
      mockPrisma.conversation.findUnique.mockResolvedValue(conversation);

      const result = await repository.getConversationById("conv-1");

      expect(mockPrisma.conversation.findUnique).toHaveBeenCalledTimes(1);
      expect(mockPrisma.conversation.findUnique).toHaveBeenCalledWith({
        where: { id: "conv-1" },
      });
      expect(result).toEqual(conversation);
    });

    it("returns null when the conversation does not exist", async () => {
      mockPrisma.conversation.findUnique.mockResolvedValue(null);

      const result = await repository.getConversationById("missing-id");

      expect(mockPrisma.conversation.findUnique).toHaveBeenCalledWith({
        where: { id: "missing-id" },
      });
      expect(result).toBeNull();
    });
  });

  describe("getAllConversations", () => {
    it("returns all conversations ordered descending by updatedAt", async () => {
      const conversations: ConversationRecord[] = [
        {
          id: "conv-2",
          title: "Latest Chat",
          createdAt: new Date("2026-01-02T00:00:00.000Z"),
          updatedAt: new Date("2026-01-02T01:00:00.000Z"),
        },
        {
          id: "conv-1",
          title: "Older Chat",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T01:00:00.000Z"),
        },
      ];
      mockPrisma.conversation.findMany.mockResolvedValue(conversations);

      const result = await repository.getAllConversations();

      expect(mockPrisma.conversation.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.conversation.findMany).toHaveBeenCalledWith({
        orderBy: { updatedAt: "desc" },
      });
      expect(result).toEqual(conversations);
    });
  });

  describe("updateConversationTitle", () => {
    it("updates the conversation title and returns the updated record", async () => {
      const updated: ConversationRecord = {
        id: "conv-1",
        title: "Updated Title",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T02:00:00.000Z"),
      };
      mockPrisma.conversation.update.mockResolvedValue(updated);

      const result = await repository.updateConversationTitle(
        "conv-1",
        "Updated Title",
      );

      expect(mockPrisma.conversation.update).toHaveBeenCalledTimes(1);
      expect(mockPrisma.conversation.update).toHaveBeenCalledWith({
        where: { id: "conv-1" },
        data: { title: "Updated Title" },
      });
      expect(result).toEqual(updated);
    });
  });

  describe("deleteConversation", () => {
    it("deletes the conversation by id and returns the deleted record", async () => {
      const deleted: ConversationRecord = {
        id: "conv-1",
        title: "Deleted Chat",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      };
      mockPrisma.conversation.delete.mockResolvedValue(deleted);

      const result = await repository.deleteConversation("conv-1");

      expect(mockPrisma.conversation.delete).toHaveBeenCalledTimes(1);
      expect(mockPrisma.conversation.delete).toHaveBeenCalledWith({
        where: { id: "conv-1" },
      });
      expect(result).toEqual(deleted);
    });
  });

  describe("error propagation", () => {
    it("propagates Prisma P2025 error on updateConversationTitle", async () => {
      const prismaError = Object.assign(
        new Error("Record to update not found."),
        { code: "P2025" },
      );
      mockPrisma.conversation.update.mockRejectedValue(prismaError);

      await expect(
        repository.updateConversationTitle("nonexistent", "New Title"),
      ).rejects.toThrow("Record to update not found.");
    });

    it("propagates Prisma P2025 error on deleteConversation", async () => {
      const prismaError = Object.assign(
        new Error("Record to delete not found."),
        { code: "P2025" },
      );
      mockPrisma.conversation.delete.mockRejectedValue(prismaError);

      await expect(
        repository.deleteConversation("nonexistent"),
      ).rejects.toThrow("Record to delete not found.");
    });

    it("propagates database connection errors", async () => {
      const dbError = new Error("Connection refused");
      mockPrisma.conversation.findMany.mockRejectedValue(dbError);

      await expect(repository.getAllConversations()).rejects.toThrow(
        "Connection refused",
      );
    });
  });
});
