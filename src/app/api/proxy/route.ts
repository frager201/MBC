import { NextRequest, NextResponse } from "next/server";

/**
 * Optimized Next.js proxy for HLS streaming
 * Better performance with caching and connection reuse
 */

const FORWARD_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36",
  Accept: "*/*",
  Referer: "https://www.mbc.net/",
  Origin: "https://www.mbc.net/",
  "Accept-Encoding": "identity", // Prevent compression for faster proxy
};

// Cache for playlist rewrites (short TTL for live streams)
const playlistCache = new Map<string, { data: string; timestamp: number }>();
const CACHE_TTL = 2000; // 2 seconds cache for playlists

function buildProxyUrl(raw: string) {
  return `/api/proxy?url=${encodeURIComponent(raw)}`;
}

function rewritePlaylist(playlistText: string, playlistUrl: string) {
  const baseUrl = playlistUrl.substring(0, playlistUrl.lastIndexOf("/") + 1);

  // Rewrite URI="..." occurrences
  playlistText = playlistText.replace(/URI\s*=\s*"(.*?)"/g, (_match, uri) => {
    const abs = uri.startsWith("http") ? uri : baseUrl + uri;
    return `URI="${buildProxyUrl(abs)}"`;
  });

  // Rewrite segment/playlist lines
  playlistText = playlistText.replace(/^[^#\r\n].*$/gm, (line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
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

  const incomingRange = req.headers.get("range") || undefined;

  // Check cache for playlists (only if no Range header)
  if (!incomingRange && target.toLowerCase().endsWith(".m3u8")) {
    const cached = playlistCache.get(target);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return new NextResponse(cached.data, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-cache",
        },
      });
    }
  }

  const fetchHeaders: Record<string, string> = {
    ...FORWARD_HEADERS,
  };
  if (incomingRange) fetchHeaders.Range = incomingRange;

  try {
    const upstream = await fetch(target, {
      headers: fetchHeaders,
      redirect: "follow",
      // Use keep-alive for better performance
      keepalive: true,
    });

    if (!upstream.ok && upstream.status !== 206) {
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

    const contentType = upstream.headers.get("content-type") || "";

    // Handle playlists
    if (
      contentType.includes("mpegurl") ||
      target.toLowerCase().endsWith(".m3u8")
    ) {
      const text = await upstream.text();
      const rewritten = rewritePlaylist(text, target);

      // Cache the rewritten playlist
      playlistCache.set(target, {
        data: rewritten,
        timestamp: Date.now(),
      });

      // Clean old cache entries (keep cache size manageable)
      if (playlistCache.size > 100) {
        const now = Date.now();
        for (const [key, value] of playlistCache.entries()) {
          if (now - value.timestamp > CACHE_TTL * 5) {
            playlistCache.delete(key);
          }
        }
      }

      return new NextResponse(rewritten, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-cache", // Important for live streams
        },
      });
    }

    // Handle segments (binary data)
    const headers: Record<string, string> = {
      "Content-Type": contentType || "application/octet-stream",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=31536000, immutable", // Segments don't change
    };

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers["Content-Range"] = contentRange;

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers["Content-Length"] = contentLength;

    // Stream the body for efficient memory usage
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

// Clean up cache periodically (if using in production)
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, value] of playlistCache.entries()) {
      if (now - value.timestamp > CACHE_TTL * 10) {
        playlistCache.delete(key);
      }
    }
  }, 30000); // Clean every 30 seconds
}
