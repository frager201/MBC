"use client";

import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Cast } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Volume2, VolumeX, Maximize, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

interface VideoPlayerProps {
  src?: string;
  className?: string;
}

export default function VideoPlayer({
  src = `/api/proxy?url=${encodeURIComponent(
    "https://mbc1-enc.edgenextcdn.net/out/v1/0965e4d7deae49179172426cbfb3bc5e/index.m3u8",
  )}`,
  className,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCasting, setIsCasting] = useState(false);
  const [castDeviceName, setCastDeviceName] = useState("");

  // Original stream URL for Chromecast
  const originalStreamUrl =
    "https://mbc1-enc.edgenextcdn.net/out/v1/0965e4d7deae49179172426cbfb3bc5e/index.m3u8";

  // --- Load Chromecast SDK ---
  useEffect(() => {
    const script = document.createElement("script");
    script.src =
      "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    script.async = true;
    document.body.appendChild(script);

    (window as any).__onGCastApiAvailable = (available: boolean) => {
      if (!available) return;
      const context = (window as any).cast.framework.CastContext.getInstance();
      context.setOptions({
        receiverApplicationId: (window as any).chrome.cast.media
          .DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: (window as any).chrome.cast.AutoJoinPolicy
          .ORIGIN_SCOPED,
      });

      context.addEventListener(
        (window as any).cast.framework.CastContextEventType
          .SESSION_STATE_CHANGED,
        (event: any) => {
          if (
            event.sessionState ===
            (window as any).cast.framework.SessionState.SESSION_STARTED
          ) {
            setIsCasting(true);
            setCastDeviceName(
              context.getCurrentSession()?.getCastDevice()?.friendlyName || "",
            );
          } else if (
            event.sessionState ===
            (window as any).cast.framework.SessionState.SESSION_ENDED
          ) {
            setIsCasting(false);
            setCastDeviceName("");
          }
        },
      );
    };

    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
    };
  }, []);

  const handleCast = async () => {
    const cast = (window as any).cast;
    if (!cast || !cast.framework) {
      alert(
        "Chromecast not available. Make sure you're using Chrome or Edge browser.",
      );
      return;
    }

    const context = cast.framework.CastContext.getInstance();
    try {
      await context.requestSession();

      const mediaInfo = new (window as any).chrome.cast.media.MediaInfo(
        originalStreamUrl,
        "application/x-mpegURL",
      );

      mediaInfo.metadata = new (
        window as any
      ).chrome.cast.media.GenericMediaMetadata();
      mediaInfo.metadata.title = "Live Stream";
      mediaInfo.metadata.subtitle = "MBC1";

      mediaInfo.streamType = (window as any).chrome.cast.media.StreamType.LIVE;

      const request = new (window as any).chrome.cast.media.LoadRequest(
        mediaInfo,
      );
      request.autoplay = true;
      request.currentTime = 0;

      const session = context.getCurrentSession();
      await session.loadMedia(request);

      console.log("Successfully casting to:", castDeviceName);
    } catch (err) {
      console.error("Cast error:", err);
      alert("Failed to cast: " + (err as Error).message);
    }
  };

  // --- Initialize HLS with optimized settings ---
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    setIsLoading(true);
    setError(null);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const attachHls = () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
        video.addEventListener("loadedmetadata", () => setIsLoading(false));
        video.play().catch(() => {});
        return;
      }

      if (Hls.isSupported()) {
        const hls = new Hls({
          debug: false,
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 90,

          // Aggressive live sync for minimal lag
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 10,
          liveDurationInfinity: true,
          highBufferWatchdogPeriod: 2,

          // Network settings
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          maxBufferSize: 60 * 1000 * 1000,
          maxBufferHole: 0.5,

          // Fragment loading
          maxLoadingDelay: 4,
          manifestLoadingTimeOut: 10000,
          manifestLoadingMaxRetry: 2,
          levelLoadingTimeOut: 10000,
          levelLoadingMaxRetry: 2,
          fragLoadingTimeOut: 20000,
          fragLoadingMaxRetry: 3,

          // Start from live edge
          startPosition: -1,
        });

        hlsRef.current = hls;
        hls.loadSource(src);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setIsLoading(false);
          // Start at live edge
          hls.startLoad(-1);
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (event, data) => {
          console.error("HLS error:", data);

          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                console.log("Network error, attempting recovery...");
                hls.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                console.log("Media error, attempting recovery...");
                hls.recoverMediaError();
                break;
              default:
                setError("Fatal error: " + data.type);
                setIsLoading(false);
                hls.destroy();
                break;
            }
          }
        });
      } else {
        setError("HLS unsupported in this browser");
        setIsLoading(false);
      }
    };

    attachHls();

    return () => {
      hlsRef.current?.destroy();
    };
  }, [src]);

  // --- Keep at live edge ---
  useEffect(() => {
    const interval = setInterval(() => {
      const video = videoRef.current;
      const hls = hlsRef.current;

      if (!video || !hls) return;

      // Check if we're falling behind live
      if (video.duration && !video.paused) {
        const lag = video.duration - video.currentTime;

        // If more than 10 seconds behind, jump to live
        if (lag > 10) {
          console.log(`Lag detected: ${lag.toFixed(2)}s, jumping to live`);
          video.currentTime = video.duration;
        }
      }
    }, 3000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div className={cn("relative w-full max-w-5xl mx-auto", className)}>
      {isCasting && (
        <div className="mb-3 p-3 rounded-lg bg-green-600 text-white text-sm font-medium">
          Casting to <b>{castDeviceName}</b>
        </div>
      )}
      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div
        ref={containerRef}
        className="relative bg-black rounded-lg overflow-hidden shadow-2xl aspect-video"
      >
        <video
          ref={videoRef}
          className="w-full h-full"
          autoPlay
          playsInline
          muted={isMuted}
        />

        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <Loader2 className="w-12 h-12 text-white animate-spin" />
          </div>
        )}

        <div className="absolute bottom-0 left-0 right-0 p-4 flex items-center justify-between bg-black/50">
          <div className="flex items-center gap-3">
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/20"
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                v.muted = !v.muted;
                setIsMuted(v.muted);
              }}
            >
              {isMuted ? (
                <VolumeX className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </Button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const v = videoRef.current;
                if (!v) return;
                const val = parseFloat(e.target.value);
                v.volume = val;
                setVolume(val);
                setIsMuted(val === 0);
              }}
              className="w-24"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/20"
              onClick={handleCast}
              title="Cast to TV"
            >
              <Cast className="w-5 h-5" />
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/20"
              onClick={() => {
                if (!containerRef.current) return;
                if (!document.fullscreenElement)
                  containerRef.current.requestFullscreen();
                else document.exitFullscreen();
              }}
              title="Fullscreen"
            >
              <Maximize className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
