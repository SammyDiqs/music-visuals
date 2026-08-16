const AUDIO_EXTENSIONS = new Set(["aac", "flac", "m4a", "mp3", "wav"]);
const DEFAULT_PREFIX = "music";
const MEDIA_URL_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function json(value, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(value), { ...init, headers });
}

function extensionForKey(key) {
  const filename = key.split("/").at(-1) || "";
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

function isAudioKey(key) {
  return AUDIO_EXTENSIONS.has(extensionForKey(key));
}

function displayTitle(key) {
  const filename = key.split("/").at(-1) || key;
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  return stem
    .replace(/^\d+[\s._-]+/, "")
    .replaceAll("_", " ")
    .replace(/\s+/g, " ")
    .trim() || filename;
}

function playlistForKey(key, prefix = DEFAULT_PREFIX) {
  const normalizedPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const prefixWithSlash = `${normalizedPrefix}/`;
  const relative = key.startsWith(prefixWithSlash) ? key.slice(prefixWithSlash.length) : key;
  return relative.includes("/") ? relative.split("/", 1)[0] : "Unsorted";
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeKey(key) {
  return toBase64Url(encoder.encode(key));
}

function decodeKey(value) {
  return decoder.decode(fromBase64Url(value));
}

async function trackID(key) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(key)));
  return Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sign(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message))),
  );
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function hasCatalogAccess(request, env) {
  const authorization = request.headers.get("authorization") || "";
  return constantTimeEqual(authorization, `Bearer ${env.APP_ACCESS_TOKEN || ""}`);
}

function isAllowedKey(key, prefix) {
  const normalizedPrefix = prefix.replace(/^\/+|\/+$/g, "");
  return key.startsWith(`${normalizedPrefix}/`) && isAudioKey(key);
}

async function listAudioObjects(bucket, prefix) {
  const objects = [];
  let cursor;

  do {
    const page = await bucket.list({
      prefix: `${prefix.replace(/^\/+|\/+$/g, "")}/`,
      limit: 1000,
      cursor,
      include: ["httpMetadata"],
    });
    objects.push(...page.objects.filter((object) => isAudioKey(object.key)));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return objects;
}

async function catalogResponse(request, env) {
  if (!hasCatalogAccess(request, env)) {
    return json({ error: "Unauthorized" }, { status: 401 });
  }

  const prefix = env.MUSIC_PREFIX || DEFAULT_PREFIX;
  const objects = await listAudioObjects(env.MUSIC_BUCKET, prefix);
  const expires = Math.floor(Date.now() / 1000) + MEDIA_URL_LIFETIME_SECONDS;
  const origin = new URL(request.url).origin;
  const playlistCounts = new Map();

  const tracks = await Promise.all(
    objects.map(async (object) => {
      const playlist = playlistForKey(object.key, prefix);
      playlistCounts.set(playlist, (playlistCounts.get(playlist) || 0) + 1);
      const encodedKey = encodeKey(object.key);
      const signature = await sign(env.MEDIA_SIGNING_SECRET, `${encodedKey}.${expires}`);
      return {
        id: await trackID(object.key),
        title: displayTitle(object.key),
        playlist,
        size: object.size,
        url: `${origin}/media/${encodedKey}?expires=${expires}&signature=${signature}`,
      };
    }),
  );

  tracks.sort((left, right) => {
    const playlistOrder = left.playlist.localeCompare(right.playlist, undefined, {
      sensitivity: "base",
    });
    return playlistOrder || left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
  });

  const playlists = Array.from(playlistCounts, ([name, trackCount]) => ({
    id: name,
    name,
    trackCount,
  })).sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));

  return json({
    generatedAt: new Date().toISOString(),
    source: "live",
    playlists,
    tracks,
  });
}

function contentTypeForKey(key) {
  switch (extensionForKey(key)) {
    case "aac":
      return "audio/aac";
    case "flac":
      return "audio/flac";
    case "m4a":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    default:
      return "audio/mpeg";
  }
}

async function authorizeMedia(url, env, encodedKey) {
  const expiresText = url.searchParams.get("expires") || "";
  const suppliedSignature = url.searchParams.get("signature") || "";
  const expires = Number(expiresText);
  if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)) return null;

  const expectedSignature = await sign(
    env.MEDIA_SIGNING_SECRET,
    `${encodedKey}.${expiresText}`,
  );
  if (!constantTimeEqual(suppliedSignature, expectedSignature)) return null;

  try {
    const key = decodeKey(encodedKey);
    return isAllowedKey(key, env.MUSIC_PREFIX || DEFAULT_PREFIX) ? key : null;
  } catch {
    return null;
  }
}

function applyObjectHeaders(object, headers, key) {
  object.writeHttpMetadata(headers);
  headers.set("accept-ranges", "bytes");
  headers.set("content-type", headers.get("content-type") || contentTypeForKey(key));
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "private, max-age=3600");
}

async function mediaResponse(request, env, encodedKey) {
  const url = new URL(request.url);
  const key = await authorizeMedia(url, env, encodedKey);
  if (!key) return new Response("Forbidden", { status: 403 });

  if (request.method === "HEAD") {
    const object = await env.MUSIC_BUCKET.head(key);
    if (!object) return new Response("Not Found", { status: 404 });
    const headers = new Headers();
    applyObjectHeaders(object, headers, key);
    headers.set("content-length", String(object.size));
    return new Response(null, { status: 200, headers });
  }

  const object = await env.MUSIC_BUCKET.get(key, {
    onlyIf: request.headers,
    range: request.headers,
  });
  if (!object) return new Response("Not Found", { status: 404 });

  const headers = new Headers();
  applyObjectHeaders(object, headers, key);
  if (!("body" in object)) return new Response(null, { status: 412, headers });

  let status = 200;
  if (request.headers.has("range") && object.range && "offset" in object.range) {
    const start = object.range.offset;
    const length = object.range.length;
    headers.set("content-range", `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set("content-length", String(length));
    status = 206;
  } else {
    headers.set("content-length", String(object.size));
  }

  return new Response(object.body, { status, headers });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/catalog") {
        return await catalogResponse(request, env);
      }

      const mediaMatch = url.pathname.match(/^\/media\/([A-Za-z0-9_-]+)$/);
      if (mediaMatch && (request.method === "GET" || request.method === "HEAD")) {
        return await mediaResponse(request, env, mediaMatch[1]);
      }

      return new Response("Not Found", { status: 404 });
    } catch {
      return json({ error: "Internal Server Error" }, { status: 500 });
    }
  },
};

export { decodeKey, displayTitle, encodeKey, playlistForKey };
