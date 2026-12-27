import { describe, expect, it } from "vitest";
import { memoryAudioStore } from "./audio-store";

describe("memory audio store", () => {
  it("keeps, lists and deletes recordings", async () => {
    const store = memoryAudioStore();
    await store.put("a", new Blob(["1"]), 10);
    await store.put("b", new Blob(["2"]), 20);
    expect((await store.get("a"))?.size).toBe(1);
    expect(await store.get("missing")).toBeNull();
    expect(await store.list()).toEqual([
      { id: "a", at: 10 },
      { id: "b", at: 20 },
    ]);
    await store.deleteMany(["a"]);
    expect(store.size()).toBe(1);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });
});
