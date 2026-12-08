import type { QueueOptions } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentProcessingJob } from "./queue.types.js";

const {
  mockRedisConnection,
  mockAdd,
  mockQueueConstructor,
  MockQueue,
} = vi.hoisted(() => {
  const mockRedisConnection = { __mockRedisConnection: true } as const;
  const mockAdd = vi.fn<
    (name: string, data: DocumentProcessingJob) => Promise<{ id: string }>
  >(async () => ({ id: "job-1" }));
  const mockQueueConstructor = vi.fn<
    (name: string, options?: QueueOptions) => void
  >();

  class MockQueue {
    public readonly add = mockAdd;

    constructor(name: string, options?: QueueOptions) {
      mockQueueConstructor(name, options);
    }
  }

  return {
    mockRedisConnection,
    mockAdd,
    mockQueueConstructor,
    MockQueue,
  };
});

vi.mock("../config/redis.js", () => ({
  redisConnection: mockRedisConnection,
}));

vi.mock("bullmq", () => ({
  Queue: MockQueue,
}));

describe("documentQueue", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls Queue constructor once with queue name "document-processing"', async () => {
    await import("./document.queue.js");

    expect(mockQueueConstructor).toHaveBeenCalledTimes(1);
    expect(mockQueueConstructor).toHaveBeenCalledWith(
      "document-processing",
      expect.any(Object),
    );
  });

  it("passes redisConnection from ../config/redis.js as options.connection", async () => {
    await import("./document.queue.js");

    const options = mockQueueConstructor.mock.calls[0]?.[1];
    expect(options).toBeDefined();
    expect(options?.connection).toBe(mockRedisConnection);
  });

  it("configures exact defaultJobOptions", async () => {
    await import("./document.queue.js");

    const options = mockQueueConstructor.mock.calls[0]?.[1];
    expect(options?.defaultJobOptions).toEqual({
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: 100,
      removeOnFail: 500,
    });
  });

  it("exports documentQueue as the Queue instance and allows adding a job", async () => {
    const { documentQueue } = await import("./document.queue.js");

    expect(documentQueue).toBeInstanceOf(MockQueue);

    const job = await documentQueue.add("process-document", {
      documentId: "doc-123",
    });

    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockAdd).toHaveBeenCalledWith("process-document", {
      documentId: "doc-123",
    });
    expect(job).toEqual({ id: "job-1" });
  });

  it("propagates initialization errors if new Queue throws", async () => {
    mockQueueConstructor.mockImplementationOnce(() => {
      throw new Error("Queue initialization failed");
    });

    await expect(import("./document.queue.js")).rejects.toThrow(
      "Queue initialization failed",
    );
  });
});
