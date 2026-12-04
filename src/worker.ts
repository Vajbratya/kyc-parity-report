import { injectExif, DEVICE_NAMES } from "./exif";

interface Env {
  ASSETS: { fetch: (r: Request) => Promise<Response> };
}

const MAX_BYTES = 12 * 1024 * 1024;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/api/devices") {
      return json(DEVICE_NAMES);
    }

    if (url.pathname === "/api/encode" && req.method === "POST") {
      try {
        return await encode(req);
      } catch (e) {
        return new Response("ERR: " + (e instanceof Error ? e.stack : String(e)), { status: 500 });
      }
    }

    return env.ASSETS.fetch(req);
  },
};

function json(v: unknown, status = 200): Response {
  return new Response(JSON.stringify(v), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Take a PNG or JPEG document rendered by the client at native size and return it as a
 * baseline 4:2:0 quality-95 JPEG carrying a full device EXIF block.
 *
 * The client already encodes at q0.95 (same libjpeg table scaling the service uses), so the
 * Worker only validates, injects EXIF and stamps the dimensions into the block.
 */
async function encode(req: Request): Promise<Response> {
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length < 1024) return json({ error: "empty body" }, 400);
  if (buf.length > MAX_BYTES) return json({ error: "too large" }, 413);

  const device = req.headers.get("x-device") ?? undefined;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;

  let jpeg = buf;
  let width = Number(req.headers.get("x-width") ?? 0);
  let height = Number(req.headers.get("x-height") ?? 0);

  if (!isJpeg) {
    return json({ error: "expected a JPEG body (client encodes at q0.95)", width, height }, 415);
  }
  if (!width || !height) {
    const dims = jpegSize(buf);
    if (!dims) return json({ error: "cannot read dimensions" }, 400);
    width = dims[0];
    height = dims[1];
  }

  const out = injectExif(jpeg, width, height, device);
  return new Response(out, {
    headers: {
      "content-type": "image/jpeg",
      "content-disposition": `inline; filename="document-${width}x${height}.jpg"`,
      "cache-control": "no-store",
      "x-width": String(width),
      "x-height": String(height),
    },
  });
}

/** Read SOFn dimensions out of a JPEG. */
function jpegSize(b: Uint8Array): [number, number] | null {
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = (b[i + 5] << 8) | b[i + 6];
      const w = (b[i + 7] << 8) | b[i + 8];
      return [w, h];
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    i += 2 + len;
  }
  return null;
}
