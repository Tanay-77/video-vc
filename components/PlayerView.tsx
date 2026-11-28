'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Play, Pause, RotateCcw, Volume2, VolumeX, Music, Square } from 'lucide-react';
import { Timeline, Clip } from '../lib/types';
import { getMediaUrl } from '../lib/media';

export interface PlayerViewProps {
  timeline: Timeline;
  time?: number;
  onTime?: (t: number) => void;
  isPlaying?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  isVideoMuted?: boolean;
  onVideoMutedChange?: (muted: boolean) => void;
  showControls?: boolean;
  className?: string;
}

// Colors for placeholder clips with no media
const PLACEHOLDER_COLORS = [
  'bg-indigo-900 border-indigo-500 text-indigo-200',
  'bg-emerald-900 border-emerald-500 text-emerald-200',
  'bg-amber-900 border-amber-500 text-amber-200',
  'bg-rose-900 border-rose-500 text-rose-200',
  'bg-purple-900 border-purple-500 text-purple-200',
  'bg-cyan-900 border-cyan-500 text-cyan-200',
];

export function PlayerView({
  timeline,
  time: propTime,
  onTime,
  isPlaying: propIsPlaying,
  onPlayingChange,
  isVideoMuted: propIsVideoMuted,
  onVideoMutedChange,
  showControls = false,
  className,
}: PlayerViewProps) {
  const [localTime, setLocalTime] = useState<number>(0);
  const [localIsPlaying, setLocalIsPlaying] = useState<boolean>(false);
  const [localIsVideoMuted, setLocalIsVideoMuted] = useState<boolean>(true); // Default muted as music sits on top
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [currentV1Src, setCurrentV1Src] = useState<string | null>(null);

  const isPlaying = propIsPlaying !== undefined ? propIsPlaying : localIsPlaying;
  const setIsPlaying = (next: boolean) => {
    if (onPlayingChange) {
      onPlayingChange(next);
    } else {
      setLocalIsPlaying(next);
    }
  };

  const isVideoMuted = propIsVideoMuted !== undefined ? propIsVideoMuted : localIsVideoMuted;
  const setIsVideoMuted = (next: boolean) => {
    if (onVideoMutedChange) {
      onVideoMutedChange(next);
    } else {
      setLocalIsVideoMuted(next);
    }
  };

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  // Determine effective playhead time
  const currentTime = propTime !== undefined ? propTime : localTime;

  const updateTime = (t: number) => {
    const clamped = Math.max(0, Math.min(totalDuration, t));
    if (onTime) {
      onTime(clamped);
    } else {
      setLocalTime(clamped);
    }
  };

  // Calculate timeline max duration
  const totalDuration = useMemo(() => {
    if (!timeline.clips || timeline.clips.length === 0) return 10;
    return Math.max(
      1,
      ...timeline.clips.map((c) => c.start + c.dur)
    );
  }, [timeline.clips]);

  // Preload / resolve blob URLs for media in timeline
  useEffect(() => {
    let isMounted = true;

    async function loadUrls() {
      const urls: Record<string, string> = {};
      for (const clip of timeline.clips) {
        if (clip.mediaId && !urls[clip.mediaId]) {
          try {
            const url = await getMediaUrl(clip.mediaId);
            if (isMounted) urls[clip.mediaId] = url;
          } catch {
            // Media not yet in IndexedDB or placeholder
          }
        }
      }
      if (isMounted) {
        setMediaUrls((prev) => ({ ...prev, ...urls }));
      }
    }

    loadUrls();
    return () => {
      isMounted = false;
    };
  }, [timeline.clips]);

  // Master playback timer
  useEffect(() => {
    if (!isPlaying) return;

    let lastTick = performance.now();
    const interval = setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;

      const next = currentTime + dt;
      if (next >= totalDuration) {
        updateTime(0);
        setIsPlaying(false);
      } else {
        updateTime(next);
      }
    }, 40);

    return () => clearInterval(interval);
  }, [isPlaying, currentTime, totalDuration]);

  // Find V1 clip covering current time t
  const currentV1Clip = useMemo(() => {
    return timeline.clips.find(
      (c) => c.track === 'V1' && currentTime >= c.start && currentTime < c.start + c.dur
    ) || null;
  }, [timeline.clips, currentTime]);

  // Synchronize V1 Video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!currentV1Clip || !currentV1Clip.mediaId) {
      // In a gap or placeholder clip: pause video element
      if (!video.paused) {
        video.pause();
      }
      return;
    }

    const clipUrl = mediaUrls[currentV1Clip.mediaId];
    if (!clipUrl) {
      if (!video.paused) video.pause();
      return;
    }

    // Set source if changed
    if (currentV1Src !== clipUrl) {
      video.src = clipUrl;
      setCurrentV1Src(clipUrl);
    }

    // Calculate target source time: sourceIn + (t - start) * speed
    const targetSourceTime =
      currentV1Clip.sourceIn + (currentTime - currentV1Clip.start) * currentV1Clip.speed;

    // Seek if drift > 0.25s
    if (Math.abs(video.currentTime - targetSourceTime) > 0.25) {
      video.currentTime = targetSourceTime;
    }

    video.playbackRate = currentV1Clip.speed;
    video.muted = isVideoMuted;

    if (isPlaying) {
      if (video.paused) {
        video.play().catch(() => { });
      }
    } else {
      if (!video.paused) {
        video.pause();
      }
    }
  }, [currentV1Clip, currentTime, isPlaying, isVideoMuted, mediaUrls, currentV1Src]);

  // Filter A1 audio clips
  const a1Clips = useMemo(() => {
    return timeline.clips.filter((c) => c.track === 'A1');
  }, [timeline.clips]);

  // Synchronize A1 Audio elements
  // "Also play the A1 audio clips: use one audio element per clip,
  // start it when the playhead enters the clip (seek to sourceIn + (t - start) * speed),
  // stop it when the clip ends, and pause it with the video."
  useEffect(() => {
    a1Clips.forEach((clip) => {
      const audio = audioRefs.current.get(clip.id);
      if (!audio) return;

      const inClip = currentTime >= clip.start && currentTime < clip.start + clip.dur;
      const targetSourceTime = clip.sourceIn + (currentTime - clip.start) * clip.speed;

      if (inClip) {
        audio.playbackRate = clip.speed;

        // Ensure source is loaded
        const clipUrl = clip.mediaId ? mediaUrls[clip.mediaId] : null;
        if (clipUrl && audio.src !== clipUrl) {
          audio.src = clipUrl;
        }

        if (isPlaying) {
          if (Math.abs(audio.currentTime - targetSourceTime) > 0.25) {
            audio.currentTime = targetSourceTime;
          }
          if (audio.paused) {
            audio.play().catch(() => { });
          }
        } else {
          // Pause with the video
          if (!audio.paused) {
            audio.pause();
          }
          if (Math.abs(audio.currentTime - targetSourceTime) > 0.1) {
            audio.currentTime = targetSourceTime;
          }
        }
      } else {
        // Playhead outside clip: stop audio
        if (!audio.paused) {
          audio.pause();
        }
        audio.currentTime = clip.sourceIn;
      }
    });
  }, [a1Clips, currentTime, isPlaying, mediaUrls]);

  // Format seconds to mm:ss.s
  const formatTimecode = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
  };

  // Find index for placeholder color
  const placeholderColorIndex = currentV1Clip
    ? Math.abs(currentV1Clip.name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)) %
    PLACEHOLDER_COLORS.length
    : 0;

  return (
    <div className={`flex flex-col justify-center ${showControls ? 'bg-[#181818] border border-[#282828] rounded-xl overflow-hidden' : ''} ${className || ''}`}>
      {/* Clean 16:9 Video Preview Frame (clickable to play/pause) */}
      <div
        onClick={() => setIsPlaying(!isPlaying)}
        className={`relative aspect-video w-full bg-[#000000] flex items-center justify-center overflow-hidden cursor-pointer ${
          showControls
            ? 'border-b border-[#282828]'
            : 'rounded-xl border border-[#262626] shadow-[0_14px_40px_rgba(0,0,0,0.65)]'
        }`}
        title={isPlaying ? 'Click to pause' : 'Click to play'}
      >
        {/* Hidden / Managed audio elements for each A1 clip */}
        {a1Clips.map((clip) => (
          <audio
            key={clip.id}
            ref={(el) => {
              if (el) audioRefs.current.set(clip.id, el);
              else audioRefs.current.delete(clip.id);
            }}
            src={clip.mediaId ? mediaUrls[clip.mediaId] : undefined}
            preload="auto"
          />
        ))}

        {/* Video Element for V1 Track */}
        <video
          ref={videoRef}
          playsInline
          preload="auto"
          className={`w-full h-full object-contain ${currentV1Clip && currentV1Clip.mediaId ? 'block' : 'hidden'}`}
        />

        {/* Placeholder Box when clip has no mediaId */}
        {currentV1Clip && !currentV1Clip.mediaId && (
          <div
            className="w-4/5 h-3/5 rounded-2xl border border-[#333333] bg-[#1e1e1e] flex flex-col items-center justify-center p-6 text-center text-[#f4f4f4]"
          >
            <h4 className="text-lg sm:text-xl font-bold truncate max-w-full text-[#f4f4f4]">
              {currentV1Clip.name}
            </h4>
            <div className="text-xs font-mono tabular-nums opacity-70 mt-2 text-[#8e8e8e]">
              {(currentTime - currentV1Clip.start).toFixed(1)}s / {currentV1Clip.dur.toFixed(1)}s
            </div>
          </div>
        )}

        {/* Black Frame in Gaps */}
        {!currentV1Clip && (
          <div className="flex flex-col items-center justify-center select-none text-[#525252]">
            <div className="w-9 h-9 rounded-full border border-[#282828] bg-[#141414]/60 flex items-center justify-center">
              <Square className="w-3 h-3 fill-current opacity-50" />
            </div>
          </div>
        )}
      </div>

      {/* Optional Playback Controls (only when showControls={true}, e.g. standalone review page) */}
      {showControls && (
        <div className="p-3 bg-[#181818] space-y-2.5">
          {/* Scrubber Bar */}
          <div className="flex items-center space-x-3">
            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.05}
              value={currentTime}
              onChange={(e) => updateTime(parseFloat(e.target.value) || 0)}
              className="flex-1 accent-white cursor-pointer h-1.5 bg-[#282828] rounded-full appearance-none"
            />
            <span className="text-xs font-mono tabular-nums text-[#8e8e8e] w-16 text-right">
              {currentTime.toFixed(1)}s
            </span>
          </div>

          {/* Icon-Only Control Buttons */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                className="p-2 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] rounded-full transition flex items-center justify-center shadow-sm"
                title={isPlaying ? 'Pause' : 'Play'}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  updateTime(0);
                }}
                className="p-2 bg-[#242424] hover:bg-[#2c2c2c] text-[#a1a1a1] hover:text-[#ffffff] rounded-full transition border border-[#2e2e2e] flex items-center justify-center"
                title="Return to start"
                aria-label="Return to start"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsVideoMuted(!isVideoMuted)}
                className={`p-2 rounded-full transition border flex items-center justify-center ${
                  isVideoMuted
                    ? 'bg-[#242424] border-[#2e2e2e] text-[#a1a1a1] hover:text-[#ffffff]'
                    : 'bg-[#ffffff] border-[#ffffff] text-[#000000]'
                }`}
                title={isVideoMuted ? 'Unmute video audio' : 'Mute video audio'}
                aria-label={isVideoMuted ? 'Unmute video audio' : 'Mute video audio'}
              >
                {isVideoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

