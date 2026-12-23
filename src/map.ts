import { utf } from "./core.ts";
import type { Item } from "./fitness.ts";

const width = 720,
  height = 400,
  margin = 42;
type Point = { x: number; y: number };

// Strava encodes latitude and longitude deltas in units of 1e-5 degrees.
function project(encoded: string) {
  if (!encoded || encoded.length > 64000) return;
  let index = 0,
    lat = 0,
    lon = 0,
    unwrapped = 0;
  function delta() {
    let n = 0;
    for (let shift = 0; shift <= 25; shift += 5) {
      const part = encoded.charCodeAt(index++) - 63;
      if (!(part >= 0 && part < 64)) return NaN;
      n |= (part & 31) << shift;
      if (part < 32) return n & 1 ? ~(n >>> 1) : n >>> 1;
    }
    return NaN;
  }
  const points: Point[] = [];
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  while (index < encoded.length) {
    lat += delta();
    const d = delta();
    lon += d;
    if (
      !(Math.abs(lat) <= 9000000 && Math.abs(lon) <= 18000000) ||
      points.length >= 8192
    )
      return;
    unwrapped += d > 18000000 ? d - 36000000 : d < -18000000 ? d + 36000000 : d;
    const x = unwrapped,
      y = -lat;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    points.push({ x, y });
  }
  const metres = (6371008.8 * Math.PI) / 18000000;
  const east = metres * Math.cos(((bottom + top) * Math.PI) / 36000000);
  const span = Math.max((right - left) * east, (bottom - top) * metres);
  if (points.length < 2 || span < 1) return;
  const scale = Math.min(
    (width - 2 * margin) / ((right - left) * east),
    (height - 2 * margin) / ((bottom - top) * metres),
  );
  let length = 0;
  for (const [i, p] of points.entries()) {
    p.x = width / 2 + (p.x - (left + right) / 2) * east * scale;
    p.y = height / 2 + (p.y - (top + bottom) / 2) * metres * scale;
    if (i) length += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    // Limit work for a corrupt trace or an unusually long series of repeated laps.
    if (length > 60000) return;
  }
  return { points, scale };
}

const colors = [
  0x10232b, 0x17323b, 0x254550, 0x0a1b22, 0x1e5b57, 0x2c9880, 0x43d6a5,
  0xa9f167, 0xf1f9ed, 0xff815d, 0x80a9ac, 0x38dda5,
];
function draw(points: Point[], step: number) {
  // Each row has a zero PNG filter byte followed by one palette index per pixel.
  const stride = width + 1,
    pixels = new Uint8Array(stride * height);
  function set(x: number, y: number, c: number) {
    if (x >= 0 && x < width && y >= 0 && y < height)
      pixels[y * stride + 1 + x] = c;
  }
  function dot(x: number, y: number, r: number, c: number) {
    x = Math.round(x);
    y = Math.round(y);
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(r * r - dy * dy));
      const start = (y + dy) * stride + x + 1;
      pixels.fill(c, start - dx, start + dx + 1);
    }
  }
  function line(a: Point, b: Point, r: number, c: number) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let k = 0; k <= steps; k++)
      dot(a.x + (dx * k) / steps, a.y + (dy * k) / steps, r, c);
  }
  for (let n = -Math.ceil(width / step); n <= width / step; n++) {
    const x = Math.round(width / 2 + n * step),
      y = Math.round(height / 2 + n * step);
    for (let i = 0; i < height; i++) set(x, i, 1);
    for (let i = 0; i < width; i++) set(i, y, 1);
    for (let m = -Math.ceil(height / step); m <= height / step; m++) {
      const v = Math.round(height / 2 + m * step);
      for (let j = -3; j <= 3; j++) {
        set(x + j, v, 2);
        set(x, v + j, 2);
      }
    }
  }
  // North arrow.
  dot(686, 34, 20, 2);
  dot(686, 34, 18, 0);
  for (let i = 0; i <= 20; i++) {
    const w = Math.floor(i * 0.39);
    for (let j = -w; j <= w; j++)
      if (i < 17 + Math.abs(j) * 0.6) set(686 + j, 23 + i, j < 0 ? 8 : 10);
  }
  for (const [r, c] of [
    [8, 3],
    [6, 4],
    [5, 5],
    [4, 6],
  ]) {
    for (let i = 1; i < points.length; i++)
      line(points[i - 1], points[i], r, c);
  }
  const first = points[0],
    last = points[points.length - 1];
  const loop = Math.hypot(first.x - last.x, first.y - last.y) < 25;
  for (const [r, c] of [
    [15, 3],
    [12, 8],
    [9, 7],
  ])
    dot(first.x, first.y, r, c);
  if (loop) {
    dot(first.x, first.y, 6, 3);
    dot(first.x, first.y, 4, 9);
  } else
    for (const [r, c] of [
      [15, 3],
      [12, 8],
      [9, 9],
    ])
      dot(last.x, last.y, r, c);
  return pixels;
}

function uint32(n: number) {
  return new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
}
function chunk(kind: string, data: Uint8Array<ArrayBuffer>) {
  const tag = utf.encode(kind);
  let crc = -1;
  for (const block of [tag, data])
    for (const b of block) {
      crc ^= b;
      for (let j = 0; j < 8; j++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  return [uint32(data.length), tag, data, uint32(~crc)];
}

async function png(pixels: Uint8Array<ArrayBuffer>) {
  const stream = new Response(pixels).body!.pipeThrough(
    new CompressionStream("deflate"),
  );
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const palette = Uint8Array.from(
    colors.flatMap((n) => [n >>> 16, n >>> 8, n]),
  );
  return new Blob(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      ...chunk(
        "IHDR",
        new Uint8Array([...uint32(width), ...uint32(height), 8, 3, 0, 0, 0]),
      ),
      ...chunk("PLTE", palette),
      ...chunk("IDAT", compressed),
      ...chunk("IEND", new Uint8Array()),
    ],
    { type: "image/png" },
  );
}

export async function routeMap(item: Item, imperial: boolean) {
  const route = project(item.map?.summary_polyline ?? "");
  if (!route) return;
  const { points, scale } = route;
  const unitsPerMetre = imperial ? 3.28084 : 1;
  const target = (64 * unitsPerMetre) / scale;
  const base = 10 ** Math.floor(Math.log10(target));
  const interval = [1, 2, 5, 10].map((k) => k * base).find((k) => k >= target)!;
  const label = imperial
    ? interval + " ft"
    : interval >= 1000
      ? interval / 1000 + " km"
      : interval + " m";
  return {
    image: await png(draw(points, (interval * scale) / unitsPerMetre)),
    label,
  };
}
