import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync, crc32 } from "node:zlib";
import { routeMap } from "../src/map.ts";

test("empty, stationary, truncated and invalid paths produce no map", async () => {
  for (const summary_polyline of [
    null,
    "",
    "????",
    "??@",
    "??!@",
    "????~",
    "?".repeat(65000),
  ]) {
    assert.equal(
      await routeMap({ map: { summary_polyline } }, false),
      undefined,
    );
  }
});
test("the PNG has valid checksums and places the finish north and east of the start", async () => {
  // Two synthetic points, from (0,0) to (0.001,0.001).
  const item = { map: { summary_polyline: "??gEgE" } };
  const { image, label } = await routeMap(item, false);
  assert.match(label, / m$/);
  assert.match((await routeMap(item, true)).label, / ft$/);
  const bytes = Buffer.from(await image.arrayBuffer());
  let raw;
  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i);
    const end = i + 8 + size;
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(i + 4, end)));
    if (bytes.toString("ascii", i + 4, i + 8) === "IDAT")
      raw = inflateSync(bytes.subarray(i + 8, end));
    i = end + 4;
  }
  assert.equal(raw.length, 721 * 400);
  const pixel = (x, y) => raw[y * 721 + 1 + x];
  assert.equal(pixel(202, 358), 7);
  assert.equal(pixel(518, 42), 9);
  assert.equal(pixel(360, 200), 6);
});
