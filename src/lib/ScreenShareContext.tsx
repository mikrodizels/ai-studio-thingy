import React, { createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode } from 'react';
import { useLiveAPI } from './useLiveAPI';

export interface ScreenCropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  aspectLabel?: string;
}

export function computeModelFrameSize(
  sourceWidth: number,
  sourceHeight: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(sourceWidth));
  const safeH = Math.max(1, Math.round(sourceHeight));
  const scale = Math.min(640 / safeW, 640 / safeH, 1);
  const evenRound = (val: number, maxVal: number) =>
    Math.min(maxVal, Math.max(2, Math.round(val / 2) * 2));

  return {
    width: evenRound(safeW * scale, safeW),
    height: evenRound(safeH * scale, safeH),
  };
}

interface ScreenShareContextType {
  isScreenSharing: boolean;
  screenStream: MediaStream | null;
  cropRegion: ScreenCropRegion | null;
  setCropRegion: (region: ScreenCropRegion | null) => void;
  startScreenShare: () => Promise<boolean>;
  stopScreenShare: () => void;
  getLatestClip: () => Promise<string | null>;
}

const ScreenShareContext = createContext<ScreenShareContextType | undefined>(undefined);

function getSupportedMimeType() {
  const types = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4'
  ];
  for (const t of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) {
      return t;
    }
  }
  return '';
}

export function ScreenShareProvider({ children }: { children: ReactNode }) {
  const { connected, session } = useLiveAPI();
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [cropRegion, setCropRegionState] = useState<ScreenCropRegion | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const activeRecordStreamRef = useRef<MediaStream | null>(null);
  const croppedStreamRef = useRef<MediaStream | null>(null);
  const cropDrawIntervalRef = useRef<number | null>(null);
  const cropSourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const cropRegionRef = useRef<ScreenCropRegion | null>(null);
  const rotateQueueRef = useRef<Promise<string | null>>(Promise.resolve(null));

  const startNewRecorder = useCallback((stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!stream.active || !track || track.readyState !== 'live') {
      return;
    }
    try {
      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const nextChunks: Blob[] = [];
      chunksRef.current = nextChunks;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          nextChunks.push(e.data);
        }
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
    } catch (recErr) {
      console.error('Failed to start MediaRecorder for screen share:', recErr);
      mediaRecorderRef.current = null;
    }
  }, []);

  const discardActiveRecorder = useCallback(() => {
    const activeRecorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try {
        activeRecorder.ondataavailable = null;
        activeRecorder.onstop = null;
        activeRecorder.stop();
      } catch (e) {
        console.error('Error stopping recorder', e);
      }
    }
    chunksRef.current = [];
  }, []);

  const stopCroppedPipeline = useCallback(() => {
    if (cropDrawIntervalRef.current !== null) {
      window.clearInterval(cropDrawIntervalRef.current);
      cropDrawIntervalRef.current = null;
    }
    if (cropSourceVideoRef.current) {
      cropSourceVideoRef.current.onloadeddata = null;
      cropSourceVideoRef.current.srcObject = null;
      cropSourceVideoRef.current = null;
    }
    if (croppedStreamRef.current) {
      croppedStreamRef.current.getTracks().forEach((track) => track.stop());
      croppedStreamRef.current = null;
    }
  }, []);

  const configureRecordingPipeline = useCallback(
    (region: ScreenCropRegion | null) => {
      const baseStream = screenStreamRef.current;
      if (!baseStream || !baseStream.active || videoTrackRef.current?.readyState !== 'live') {
        return;
      }

      discardActiveRecorder();
      stopCroppedPipeline();

      if (!region || region.width <= 0 || region.height <= 0) {
        activeRecordStreamRef.current = baseStream;
        startNewRecorder(baseStream);
        return;
      }

      const evenDim = (val: number) => Math.max(2, Math.round(val / 2) * 2);
      const canvas = document.createElement('canvas');
      canvas.width = evenDim(region.width);
      canvas.height = evenDim(region.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      const cropVideo = document.createElement('video');
      cropVideo.srcObject = baseStream;
      cropVideo.muted = true;
      cropVideo.playsInline = true;
      cropSourceVideoRef.current = cropVideo;

      const drawCroppedFrame = () => {
        const vw = cropVideo.videoWidth;
        const vh = cropVideo.videoHeight;
        if (cropVideo.readyState < 2 || vw <= 0 || vh <= 0 || !ctx) return;

        const sx = Math.max(0, Math.min(vw - 1, Math.round(region.x)));
        const sy = Math.max(0, Math.min(vh - 1, Math.round(region.y)));
        const sw = Math.max(2, Math.min(vw - sx, Math.round(region.width)));
        const sh = Math.max(2, Math.min(vh - sy, Math.round(region.height)));
        const cw = Math.min(vw - sx, evenDim(sw));
        const ch = Math.min(vh - sy, evenDim(sh));
        if (cw < 2 || ch < 2) return;

        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        ctx.drawImage(cropVideo, sx, sy, cw, ch, 0, 0, cw, ch);
      };

      cropVideo.onloadeddata = () => {
        drawCroppedFrame();
      };
      cropVideo.play().catch(() => {});

      cropDrawIntervalRef.current = window.setInterval(drawCroppedFrame, 67);
      const croppedStream = canvas.captureStream(15);
      croppedStreamRef.current = croppedStream;
      activeRecordStreamRef.current = croppedStream;
      startNewRecorder(croppedStream);
    },
    [discardActiveRecorder, startNewRecorder, stopCroppedPipeline]
  );

  const setCropRegion = useCallback(
    (region: ScreenCropRegion | null) => {
      const prev = cropRegionRef.current;
      const isUnchanged =
        prev === region ||
        (prev !== null &&
          region !== null &&
          prev.x === region.x &&
          prev.y === region.y &&
          prev.width === region.width &&
          prev.height === region.height &&
          prev.aspectLabel === region.aspectLabel);
      if (isUnchanged) return;

      cropRegionRef.current = region;
      setCropRegionState(region);
      configureRecordingPipeline(region);
    },
    [configureRecordingPipeline]
  );

  const stopScreenShare = useCallback(() => {
    discardActiveRecorder();
    stopCroppedPipeline();
    activeRecordStreamRef.current = null;

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(track => track.stop());
      screenStreamRef.current = null;
    }
    if (videoTrackRef.current) {
      videoTrackRef.current.stop();
      videoTrackRef.current = null;
    }

    cropRegionRef.current = null;
    setCropRegionState(null);
    setScreenStream(null);
    setIsScreenSharing(false);
  }, [discardActiveRecorder, stopCroppedPipeline]);

  // If live call disconnects, stop screen share automatically
  useEffect(() => {
    if (!connected && isScreenSharing) {
      stopScreenShare();
    }
  }, [connected, isScreenSharing, stopScreenShare]);

  useEffect(() => {
    return () => {
      discardActiveRecorder();
      stopCroppedPipeline();
    };
  }, [discardActiveRecorder, stopCroppedPipeline]);

  const startScreenShare = async (): Promise<boolean> => {
    if (!connected) return false;

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { max: 30 }
        },
        audio: false
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        return false;
      }

      videoTrackRef.current = videoTrack;
      screenStreamRef.current = stream;
      activeRecordStreamRef.current = stream;
      videoTrack.onended = () => {
        stopScreenShare();
      };

      stopCroppedPipeline();
      cropRegionRef.current = null;
      setCropRegionState(null);
      setScreenStream(stream);
      setIsScreenSharing(true);

      // Initialize MediaRecorder for chunking self-contained video clips between replies
      startNewRecorder(stream);

      return true;
    } catch (err) {
      console.error('User cancelled or screen share failed:', err);
      screenStreamRef.current = null;
      activeRecordStreamRef.current = null;
      setIsScreenSharing(false);
      setScreenStream(null);
      return false;
    }
  };

  const getLatestClip = useCallback((): Promise<string | null> => {
    const run = async (): Promise<string | null> => {
      const recorder = mediaRecorderRef.current;
      const stream = activeRecordStreamRef.current || screenStreamRef.current;
      const capturedChunks = chunksRef.current;

      if (!recorder || recorder.state === 'inactive') {
        chunksRef.current = [];
        if (stream && stream.active && stream.getVideoTracks()[0]?.readyState === 'live') {
          startNewRecorder(stream);
        }
        if (capturedChunks.length === 0) return null;
        const fallbackBlob = new Blob(capturedChunks, {
          type: getSupportedMimeType() || 'video/webm',
        });
        return fallbackBlob.size > 0 ? URL.createObjectURL(fallbackBlob) : null;
      }

      const mimeType = recorder.mimeType || getSupportedMimeType() || 'video/webm';
      mediaRecorderRef.current = null;
      chunksRef.current = [];

      // Spin up the next recorder on the active stream (cropped or full) immediately so no frames are lost between turns
      if (stream && stream.active && stream.getVideoTracks()[0]?.readyState === 'live') {
        startNewRecorder(stream);
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timeoutId = window.setTimeout(finish, 600);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            capturedChunks.push(e.data);
          }
        };
        recorder.onstop = () => {
          window.clearTimeout(timeoutId);
          finish();
        };
        try {
          recorder.stop();
        } catch {
          window.clearTimeout(timeoutId);
          finish();
        }
      });

      if (capturedChunks.length === 0) {
        return null;
      }
      const blob = new Blob(capturedChunks, { type: mimeType });
      if (blob.size === 0) return null;
      return URL.createObjectURL(blob);
    };

    const next = rotateQueueRef.current.then(run, run);
    rotateQueueRef.current = next;
    return next;
  }, [startNewRecorder]);

  useEffect(() => {
    (window as any).__getLatestScreenShareClip = getLatestClip;
    return () => {
      delete (window as any).__getLatestScreenShareClip;
    };
  }, [getLatestClip]);

  // Periodically send current screen frame (cropped region if selected) to Gemini Live API session
  useEffect(() => {
    if (!isScreenSharing || !screenStream || !connected || !session) return;

    const video = document.createElement('video');
    video.srcObject = screenStream;
    video.muted = true;
    video.play().catch(() => {});

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    const interval = setInterval(() => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (video.readyState >= 2 && vw > 0 && vh > 0 && ctx && session) {
        const activeCrop = cropRegionRef.current;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;

        if (activeCrop && activeCrop.width > 0 && activeCrop.height > 0) {
          sx = Math.max(0, Math.min(vw - 1, Math.round(activeCrop.x)));
          sy = Math.max(0, Math.min(vh - 1, Math.round(activeCrop.y)));
          sw = Math.max(1, Math.min(vw - sx, Math.round(activeCrop.width)));
          sh = Math.max(1, Math.min(vh - sy, Math.round(activeCrop.height)));
        }

        const targetSize = computeModelFrameSize(sw, sh);
        canvas.width = targetSize.width;
        canvas.height = targetSize.height;
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        const base64Data = dataUrl.split(',')[1];
        if (base64Data) {
          try {
            session.sendRealtimeInput({
              video: {
                mimeType: 'image/jpeg',
                data: base64Data
              }
            });
          } catch (e) {
            console.error('Error sending frame to live session', e);
          }
        }
      }
    }, 1200);

    return () => {
      clearInterval(interval);
      video.srcObject = null;
    };
  }, [isScreenSharing, screenStream, connected, session]);

  return (
    <ScreenShareContext.Provider
      value={{
        isScreenSharing,
        screenStream,
        cropRegion,
        setCropRegion,
        startScreenShare,
        stopScreenShare,
        getLatestClip
      }}
    >
      {children}
    </ScreenShareContext.Provider>
  );
}

export function useScreenShare() {
  const context = useContext(ScreenShareContext);
  if (!context) {
    throw new Error('useScreenShare must be used within a ScreenShareProvider');
  }
  return context;
}
