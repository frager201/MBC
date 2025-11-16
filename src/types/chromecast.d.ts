declare global {
  interface Window {
    __onGCastApiAvailable: (isAvailable: boolean) => void;
  }

  namespace cast {
    namespace framework {
      class CastContext {
        static getInstance(): CastContext;
        setOptions(options: any): void;
        addEventListener(eventType: string, listener: (event: any) => void): void;
        requestSession(): Promise<any>;
        getCurrentSession(): any;
      }

      enum CastContextEventType {
        SESSION_STATE_CHANGED = "sessionstatechanged",
      }

      enum SessionState {
        SESSION_STARTED = "SESSION_STARTED",
        SESSION_RESUMED = "SESSION_RESUMED",
        SESSION_ENDED = "SESSION_ENDED",
      }
    }
  }

  namespace chrome {
    namespace cast {
      class Volume {
        constructor(level: number, muted: boolean);
      }

      namespace media {
        const DEFAULT_MEDIA_RECEIVER_APP_ID: string;

        class MediaInfo {
          constructor(contentId: string, contentType: string);
          streamType: string;
          customData: any;
        }

        class LoadRequest {
          constructor(mediaInfo: MediaInfo);
          currentTime: number;
          autoplay: boolean;
        }

        class PauseRequest {}
        class PlayRequest {}
        class SeekRequest {
          currentTime: number;
        }

        class VolumeRequest {
          constructor(volume: Volume);
        }

        enum StreamType {
          LIVE = "LIVE",
          BUFFERED = "BUFFERED",
        }
      }

      enum AutoJoinPolicy {
        ORIGIN_SCOPED = "origin_scoped",
      }
    }
  }
}

export {};