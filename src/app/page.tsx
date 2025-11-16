import VideoPlayer from "@/components/VideoPlayer";

export default function Page() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-6xl">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold mb-2">Comcast Stream Player</h1>
          <p className="text-muted-foreground">
            Stream M3U8 content with Chromecast support
          </p>
        </div>
        <VideoPlayer />
      </div>
    </div>
  );
}