import { NextRequest, NextResponse } from "next/server";

/**
 * Next.js App Router API: /api/proxy?url=<encoded-target>
 *
 * - Rewrites .m3u8 playlists so every relative/absolute URI points back to this proxy
 * - Streams binary segments (.ts), key files, etc. through unchanged
 * - Forwards Range header when present
 * - Sets CORS headers
 */

const FORWARD_HEADERS = {
  // Make this look like a normal browser to the origin CDN
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36",
  Accept: "*/*",
  // You can change these if the origin expects a different referer/origin
  Referer: "https://www.mbc.net/",
  Origin: "https://www.mbc.net/",
};

function buildProxyUrl(raw: string) {
  return `/api/proxy?url=${encodeURIComponent(raw)}`;
}

/** Utility that rewrites playlist text: relative and absolute URIs -> proxied URIs */
function rewritePlaylist(playlistText: string, playlistUrl: string) {
  // base URL for resolving relative links
  const baseUrl = playlistUrl.substring(0, playlistUrl.lastIndexOf("/") + 1);

  // 1) Replace URI="..." occurrences (EXT-X-KEY, etc.)
  playlistText = playlistText.replace(/URI\s*=\s*"(.*?)"/g, (_match, uri) => {
    // absolute?
    const abs = uri.startsWith("http") ? uri : baseUrl + uri;
    return `URI="${buildProxyUrl(abs)}"`;
  });

  // 2) Replace lines that are non-comment URIs (segments / sub-playlists)
  // lines that do not start with '#' and are not empty
  playlistText = playlistText.replace(/^[^#\r\n].*$/gm, (line) => {
    const trimmed = line.trim();
    // if already data URI or javascript pseudo, skip
    if (!trimmed) return line;
    // if it's already a full URL, use it; otherwise resolve relative to base
    const resolved = trimmed.startsWith("http") ? trimmed : baseUrl + trimmed;
    return buildProxyUrl(resolved);
  });

  return playlistText;
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,OPTIONS,HEAD",
      "Access-Control-Allow-Headers": "Range,Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const target = url.searchParams.get("url");

  if (!target) {
    return NextResponse.json(
      { error: "Missing url parameter" },
      { status: 400 },
    );
  }

  // forward Range header (for seeking / partial content)
  const incomingRange = req.headers.get("range") || undefined;

  // Build fetch headers: forward Range if present, plus our spoof headers
  const fetchHeaders: Record<string, string> = {
    ...FORWARD_HEADERS,
  };
  if (incomingRange) fetchHeaders.Range = incomingRange;

  try {
    const upstream = await fetch(target, {
      headers: fetchHeaders,
      redirect: "follow",
    });

    // if upstream responded with non-OK (e.g. 403) forward that status
    if (!upstream.ok && upstream.status !== 206) {
      // try to stream the error status and message
      const bodyText = await upstream.text().catch(() => "");
      return new NextResponse(
        bodyText || `Upstream returned ${upstream.status}`,
        {
          status: upstream.status,
          headers: {
            "Access-Control-Allow-Origin": "*",
          },
        },
      );
    }

    // Determine content-type
    const contentType = upstream.headers.get("content-type") || "";

    // If it's a playlist (m3u8) — rewrite all references to go through this proxy
    if (
      contentType.includes("mpegurl") ||
      target.toLowerCase().endsWith(".m3u8")
    ) {
      const text = await upstream.text();

      const rewritten = rewritePlaylist(text, target);

      return new NextResponse(rewritten, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // If it's not a playlist, stream binary (segments, keys, etc.)
    // Preserve status (200 or 206) and content-type and content-range if present
    const headers: Record<string, string> = {
      "Content-Type": contentType || "application/octet-stream",
      "Access-Control-Allow-Origin": "*",
    };

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers["Content-Range"] = contentRange;

    // Stream the body directly so we don't buffer large segments in memory
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (err) {
    console.error("Proxy error:", err);
    return NextResponse.json(
      { error: "Proxy failed", details: String(err) },
      { status: 500 },
    );
  }
}
