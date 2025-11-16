"use client";

import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Cast } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Play, Pause, Volume2, VolumeX, Maximize, Loader2 } from "lucide-react";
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

  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(true);
  const controlsTimeoutRef = useRef<number | undefined>(undefined);

  // CASTING STATE
  const [isCasting, setIsCasting] = useState(false);
  const [castDeviceName, setCastDeviceName] = useState("");

  // Load Google Cast SDK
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

      // Detect changes (casting started/stopped)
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
      document.body.removeChild(script);
    };
  }, []);

  // Cast Button Handler
  const handleCast = () => {
    const cast = (window as any).cast;
    if (!cast || !cast.framework) return alert("Chromecast not available");

    const context = cast.framework.CastContext.getInstance();

    context
      .requestSession()
      .then(() => {
        const mediaInfo = new (window as any).chrome.cast.media.MediaInfo(
          src,
          "application/x-mpegURL",
        );

        const request = new (window as any).chrome.cast.media.LoadRequest(
          mediaInfo,
        );

        context.getCurrentSession().loadMedia(request);
      })
      .catch((err: any) => console.error("Cast error:", err));
  };

  // Initialize HLS or native playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    setIsLoading(true);
    setError(null);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
      video.addEventListener("loadedmetadata", () => setIsLoading(false));
      video.addEventListener("error", () => {
        setError("Failed to load stream");
        setIsLoading(false);
      });

      video.play().catch(() => {});
      return;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        xhrSetup(xhr) {
          xhr.withCredentials = false;
        },
      });

      hlsRef.current = hls;

      hls.on(Hls.Events.ERROR, (event, data) => {
        console.error(data);
        if (data.fatal) setError("Stream failed");
      });

      hls.loadSource(src);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setIsLoading(false);
        video.play().catch(() => {});
      });

      return () => hls.destroy();
    }

    setError("HLS unsupported in this browser");
    setIsLoading(false);
  }, [src]);

  // Video event listeners
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const updateTime = () => setCurrentTime(v.currentTime);
    const updateDuration = () => setDuration(v.duration || 0);

    v.addEventListener("timeupdate", updateTime);
    v.addEventListener("durationchange", updateDuration);

    return () => {
      v.removeEventListener("timeupdate", updateTime);
      v.removeEventListener("durationchange", updateDuration);
    };
  }, []);

  // Controls auto-hide
  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (isPlaying) setShowControls(false);
    }, 3000);
  };

  const formatTime = (t: number) => {
    if (!t || !isFinite(t)) return "0:00";
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    v.paused ? v.play() : v.pause();
  };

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
        onMouseMove={handleMouseMove}
        onMouseLeave={() => isPlaying && setShowControls(false)}
      >
        <video
          ref={videoRef}
          className="w-full h-full"
          autoPlay
          playsInline
          onClick={togglePlay}
        />

        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <Loader2 className="w-12 h-12 text-white animate-spin" />
          </div>
        )}

        {/* bottom controls */}
        <div
          className={cn(
            "absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-6 transition-opacity duration-300",
            showControls ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="space-y-4">
            <Slider
              value={[currentTime]}
              max={duration || 100}
              step={0.1}
              onValueChange={(x) => {
                const v = videoRef.current;
                if (v) v.currentTime = x[0];
                setCurrentTime(x[0]);
              }}
            />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                {/* play / pause */}
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/20"
                  onClick={togglePlay}
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5" />
                  ) : (
                    <Play className="w-5 h-5" />
                  )}
                </Button>

                {/* volume */}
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

                <Slider
                  value={[isMuted ? 0 : volume]}
                  max={1}
                  step={0.01}
                  className="w-24"
                  onValueChange={(x) => {
                    const v = videoRef.current;
                    if (!v) return;

                    const newVol = x[0];
                    v.volume = newVol;
                    setVolume(newVol);
                    setIsMuted(newVol === 0);
                  }}
                />

                <span className="text-white text-sm font-medium">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>

              {/* CAST + FULLSCREEN */}
              <div className="flex items-center gap-2">
                {/* Chromecast button */}
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/20"
                  onClick={handleCast}
                >
                  <Cast className="w-5 h-5" />
                </Button>

                {/* fullscreen */}
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/20"
                  onClick={() => {
                    if (!containerRef.current) return;

                    if (!document.fullscreenElement) {
                      containerRef.current.requestFullscreen();
                    } else {
                      document.exitFullscreen();
                    }
                  }}
                >
                  <Maximize className="w-5 h-5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
