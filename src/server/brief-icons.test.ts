// @vitest-environment node
import { expect, it, vi } from "vitest";
import { publishIcon, serveBriefIcon } from "./brief-icons";

it("publishes only cached PNG copies and rejects private asset paths", async () => {
  const data = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==",
    ), c=>c.charCodeAt(0),
  ).buffer;
  const objects = new Set(["item/test"]);
  const put = vi.fn((key: string) => {
    objects.add(key);
  });
  const get = vi.fn((key: string) =>
    objects.has(key) ? { body: data, arrayBuffer: () => Promise.resolve(data) } : null,
  );
  const bucket = {
    head: (key: string) => (objects.has(key) ? { etag: "v1", httpMetadata: { contentType: "image/png" } } : null),
    get,
    put,
  } as unknown as R2Bucket;
  const publish = (path: string) => publishIcon(bucket, path, "https://app.test");
  expect(await publish("/api/assets/avatar/test")).toBeNull();
  expect(await publish("/api/assets/item/missing")).toBeNull();
  const url = await publish("/api/assets/item/test");
  expect(url).toMatch(/^https:\/\/app.test\/api\/line\/icons\/[\w-]+\.png$/);
  expect(await publish("/api/assets/item/test")).toBe(url);
  expect(put).toHaveBeenCalledTimes(1);
  const response = await serveBriefIcon(bucket, url!.split("/").at(-1)!);
  expect(response.headers.get("Content-Type")).toBe("image/png");
  expect(await response.arrayBuffer()).toEqual(data);
  get.mockClear();
  expect((await serveBriefIcon(bucket, "../item/test")).status).toBe(404);
  expect(get).not.toHaveBeenCalled();
});
