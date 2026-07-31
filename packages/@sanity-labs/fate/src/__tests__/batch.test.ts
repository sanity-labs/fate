import { describe, expect, test, vi } from "vitest";
import { createBatchedUpdate } from "../batch.ts";

type Attributes = { body: string; title: string };

const ok = { error: undefined };

describe("createBatchedUpdate", () => {
  test("flush is a no-op when nothing is buffered", async () => {
    const commit = vi.fn(async () => ok);
    const batch = createBatchedUpdate<Attributes>(commit);

    expect(await batch.flush()).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  test("merges pushes with newest value per field winning", async () => {
    const commit = vi.fn(async () => ok);
    const batch = createBatchedUpdate<Attributes>(commit);

    batch.push({ title: "T" });
    batch.push({ title: "Ty" });
    batch.push({ body: "B" });
    batch.push({ title: "Typ" });

    await batch.flush();

    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith({ body: "B", title: "Typ" });
  });

  test("pushes during an in-flight commit land in the next flush", async () => {
    const resolvers: Array<(value: { error: Error | undefined }) => void> = [];
    const commit = vi.fn(
      () =>
        new Promise<{ error: Error | undefined }>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const batch = createBatchedUpdate<Attributes>(commit);

    batch.push({ title: "first" });
    const firstFlush = batch.flush();

    // Simulates keystrokes arriving while the first request is in flight.
    batch.push({ title: "first plus" });
    batch.push({ body: "typed meanwhile" });

    resolvers[0]!(ok);
    await firstFlush;

    const secondFlush = batch.flush();
    resolvers[1]!(ok);
    await secondFlush;

    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenNthCalledWith(1, { title: "first" });
    expect(commit).toHaveBeenNthCalledWith(2, { body: "typed meanwhile", title: "first plus" });
  });

  test("keystroke storm through a serialized queue collapses into few commits", async () => {
    let inFlight = 0;
    const commit = vi.fn(async (set: Partial<Attributes>) => {
      inFlight += 1;
      expect(inFlight).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      void set;
      return ok;
    });
    const batch = createBatchedUpdate<Attributes>(commit);

    // Emulates `useActionState`: dispatches run strictly one after another.
    let queue: Promise<unknown> = Promise.resolve();
    const dispatchFlush = () => {
      queue = queue.then(() => batch.flush());
      return queue;
    };

    const text = "typing quickly";
    for (const [index] of [...text].entries()) {
      batch.push({ title: text.slice(0, index + 1) });
      void dispatchFlush();
      // eslint-disable-next-line no-await-in-loop -- keystroke pacing
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await queue;

    expect(commit.mock.calls.length).toBeLessThan(text.length / 2);
    expect(commit.mock.calls.at(-1)?.[0]).toEqual({ title: text });
  });

  test("re-buffers a failed commit and retries it on the next flush", async () => {
    const error = new Error("offline");
    const commit = vi
      .fn(async (_set: Partial<Attributes>): Promise<{ error: Error | undefined }> => ok)
      .mockResolvedValueOnce({ error });
    const batch = createBatchedUpdate<Attributes>(commit);

    batch.push({ title: "will fail" });
    const result = await batch.flush();
    expect(result?.error).toBe(error);

    // Newer pushes win over the re-buffered failed patch.
    batch.push({ body: "new" });
    await batch.flush();

    expect(commit).toHaveBeenNthCalledWith(2, { body: "new", title: "will fail" });
  });
});
