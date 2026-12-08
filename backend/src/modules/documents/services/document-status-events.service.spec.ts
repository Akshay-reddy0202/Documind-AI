import { afterEach, describe, expect, it, vi } from "vitest";

const { mockPublish, redisConstructorOptions } = vi.hoisted(() => ({
  mockPublish: vi.fn(),
  redisConstructorOptions: [] as Array<{ host: string; port: number }>,
}));

vi.mock("ioredis", () => ({
  Redis: vi.fn(function (options: { host: string; port: number }) {
    redisConstructorOptions.push(options);
    return {
      publish: mockPublish,
    };
  }),
}));

vi.mock("../../../config/env.js", () => ({
  env: {
    REDIS_HOST: "redis.test.local",
    REDIS_PORT: 6380,
  },
}));

import { publishDocumentStatus } from "./document-status-events.service.js";

describe("document-status-events.service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("constructs Redis with env.REDIS_HOST and env.REDIS_PORT", () => {
    expect(redisConstructorOptions).toEqual([
      {
        host: "redis.test.local",
        port: 6380,
      },
    ]);
  });

  it("publishes serialized event to document-status channel", async () => {
    mockPublish.mockResolvedValue(1);

    await publishDocumentStatus({
      documentId: "doc-42",
      status: "PROCESSED",
    });

    expect(mockPublish).toHaveBeenCalledWith(
      "document-status",
      JSON.stringify({
        documentId: "doc-42",
        status: "PROCESSED",
      }),
    );
  });

  it("propagates Redis publish rejection", async () => {
    mockPublish.mockRejectedValue(new Error("Redis publish failed"));

    await expect(
      publishDocumentStatus({
        documentId: "doc-42",
        status: "FAILED",
      }),
    ).rejects.toThrow("Redis publish failed");
  });
});
