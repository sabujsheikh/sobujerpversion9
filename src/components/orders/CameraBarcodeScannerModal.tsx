import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X, Flashlight, Camera, RotateCcw, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import type { ScanLookupResult } from '../../lib/barcodeScanner';

export const SUPPORTED_BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
] as const;

/**
 * Prevents duplicate reads of the same barcode across consecutive video frames,
 * while letting the cashier scan a second bottle of the same item after moving
 * it out of frame briefly (>=450ms) or holding steady past the cooldown (1800ms).
 */
export class CameraFrameDeduplicator {
  private lastCode = '';
  private lastAcceptedAt = 0;
  private missingSince: number | null = null;
  private readonly cooldownMs: number;
  private readonly clearAfterMissingMs: number;

  constructor(cooldownMs = 1800, clearAfterMissingMs = 450) {
    this.cooldownMs = cooldownMs;
    this.clearAfterMissingMs = clearAfterMissingMs;
  }

  public shouldAccept(code: string, nowMs = Date.now()): boolean {
    const clean = code.trim();
    if (!clean) return false;
    this.missingSince = null;

    if (clean === this.lastCode && nowMs - this.lastAcceptedAt < this.cooldownMs) {
      return false;
    }

    this.lastCode = clean;
    this.lastAcceptedAt = nowMs;
    return true;
  }

  public noteEmptyFrame(nowMs = Date.now()): void {
    if (!this.lastCode) return;
    if (this.missingSince === null) {
      this.missingSince = nowMs;
      return;
    }
    if (nowMs - this.missingSince >= this.clearAfterMissingMs) {
      this.lastCode = '';
      this.missingSince = null;
    }
  }

  public reset(): void {
    this.lastCode = '';
    this.lastAcceptedAt = 0;
    this.missingSince = null;
  }
}

export function createZxingReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  return reader;
}

function tryDecodeSourceWithZxing(
  reader: MultiFormatReader,
  source: RGBLuminanceSource,
  useGlobalHistogram = false
): string | null {
  try {
    const binarizer = useGlobalHistogram
      ? new GlobalHistogramBinarizer(source)
      : new HybridBinarizer(source);
    const bitmap = new BinaryBitmap(binarizer);
    const result = reader.decodeWithState(bitmap);
    return result?.getText()?.trim() || null;
  } catch {
    return null;
  } finally {
    reader.reset();
  }
}

function rotateLuminance90Clockwise(
  luminances: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const rotated = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const srcRowOffset = y * width;
    const dstCol = height - 1 - y;
    for (let x = 0; x < width; x++) {
      rotated[x * height + dstCol] = luminances[srcRowOffset + x];
    }
  }
  return rotated;
}

export function decodeRgbaFrameWithZxing(
  reader: MultiFormatReader,
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  const pixelCount = width * height;
  const luminances = new Uint8ClampedArray(pixelCount);
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    luminances[i] = (r + (g << 1) + b) >> 2;
  }

  const horizontalSource = new RGBLuminanceSource(luminances, width, height);
  const horizontalHit = tryDecodeSourceWithZxing(reader, horizontalSource, false);
  if (horizontalHit) return horizontalHit;

  // RGBLuminanceSource in @zxing/library does not support rotation, so rotate 90deg
  // to decode vertical barcodes held in portrait orientation on mobile phones.
  const rotatedLuminances = rotateLuminance90Clockwise(luminances, width, height);
  const rotatedSource = new RGBLuminanceSource(rotatedLuminances, height, width);
  const rotatedHit = tryDecodeSourceWithZxing(reader, rotatedSource, false);
  if (rotatedHit) return rotatedHit;

  // Fallback binarizer for glossy/reflective perfume boxes under bright counter lights.
  return (
    tryDecodeSourceWithZxing(reader, horizontalSource, true) ||
    tryDecodeSourceWithZxing(reader, rotatedSource, true)
  );
}

interface NativeBarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): NativeBarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

async function createNativeDetectorIfSupported(): Promise<NativeBarcodeDetectorLike | null> {
  const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike };
  if (typeof window === 'undefined' || !win.BarcodeDetector) return null;
  try {
    if (typeof win.BarcodeDetector.getSupportedFormats === 'function') {
      const supported = await win.BarcodeDetector.getSupportedFormats();
      const formats = SUPPORTED_BARCODE_FORMATS.filter(f => supported.includes(f));
      if (formats.length === 0) return null;
      return new win.BarcodeDetector({ formats });
    }
    return new win.BarcodeDetector({ formats: [...SUPPORTED_BARCODE_FORMATS] });
  } catch {
    return null;
  }
}

function isPermissionCameraError(err: any): boolean {
  const name = err?.name || '';
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  );
}

export interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (code: string) => Promise<ScanLookupResult> | ScanLookupResult;
  title?: string;
}

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  title = 'Scan Barcode with Camera',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const dedupRef = useRef<CameraFrameDeduplicator>(new CameraFrameDeduplicator(1800, 450));
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [scanCount, setScanCount] = useState<number>(0);
  const [lastFeedback, setLastFeedback] = useState<{
    ok: boolean;
    message: string;
    code: string;
  } | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const stopCameraResources = useCallback(() => {
    const track = trackRef.current;
    if (track) {
      try {
        const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
        if (caps?.torch) {
          void track.applyConstraints({ advanced: [{ torch: false }] } as unknown as MediaTrackConstraints).catch(() => {});
        }
      } catch {
        // Ignore torch cleanup failures
      }
      trackRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleClose = useCallback(() => {
    stopCameraResources();
    dedupRef.current.reset();
    onCloseRef.current();
  }, [stopCameraResources]);

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints);
      setTorchOn(next);
    } catch {
      setLastFeedback({
        ok: false,
        code: '',
        message: 'Flashlight toggle is not supported on this camera.',
      });
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCameraResources();
      dedupRef.current.reset();
      return;
    }

    let cancelled = false;
    let loopTimer: ReturnType<typeof setTimeout> | null = null;
    let zxingReader: MultiFormatReader | null = null;
    let videoMetaHandler: (() => void) | null = null;

    setCameraState('starting');
    setCameraError('');
    setLastFeedback(null);
    setScanCount(0);
    dedupRef.current.reset();

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError(
          typeof window !== 'undefined' && window.isSecureContext === false
            ? 'Camera access requires a secure HTTPS connection.'
            : 'Camera is not supported in this browser.'
        );
        return;
      }

      let stream: MediaStream | null = null;
      let lastErr: any = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (err: any) {
        lastErr = err;
        if (!isPermissionCameraError(err)) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'environment' },
              audio: false,
            });
          } catch (fallbackErr: any) {
            lastErr = fallbackErr;
            if (!isPermissionCameraError(fallbackErr)) {
              try {
                stream = await navigator.mediaDevices.getUserMedia({
                  video: true,
                  audio: false,
                });
              } catch (anyCamErr: any) {
                lastErr = anyCamErr;
              }
            }
          }
        }
      }

      if (!stream) {
        if (cancelled) return;
        const name = lastErr?.name || '';
        if (isPermissionCameraError(lastErr)) {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings and tap Retry.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('No camera was detected on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError('Camera is currently in use by another app.');
        } else {
          setCameraError(lastErr?.message || 'Unable to start camera.');
        }
        setCameraState('error');
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0] || null;
      trackRef.current = videoTrack;

      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        try {
          const caps = videoTrack.getCapabilities() as {
            torch?: boolean;
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps?.torch));
          if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous')) {
            void videoTrack
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' }],
              } as unknown as MediaTrackConstraints)
              .catch(() => {});
          }
        } catch {
          setTorchSupported(false);
        }
      }

      const videoEl = videoRef.current;
      if (videoEl) {
        // Ensure inline muted attributes are set before attaching srcObject (required by iOS Safari)
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.setAttribute('muted', 'true');
        videoEl.srcObject = stream;

        videoMetaHandler = () => {
          if (!cancelled && videoEl.paused) {
            void videoEl.play().catch(() => {});
          }
        };
        videoEl.addEventListener('loadedmetadata', videoMetaHandler);

        try {
          await videoEl.play();
        } catch {
          // Autoplay promise may reject before metadata arrives or if closed mid-start
        }
      }

      if (cancelled) {
        stopCameraResources();
        return;
      }

      let nativeDetector = await createNativeDetectorIfSupported();
      if (!nativeDetector) {
        zxingReader = createZxingReader();
      }

      if (cancelled) {
        stopCameraResources();
        return;
      }

      setCameraState('active');

      let nativeFailureCount = 0;
      let consecutiveNativeEmpty = 0;

      const decodeWithZxingCanvas = (vid: HTMLVideoElement): string | null => {
        if (!zxingReader) {
          zxingReader = createZxingReader();
        }
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const maxDim = Math.max(vid.videoWidth, vid.videoHeight);
        const scale = maxDim > 960 ? 960 / maxDim : 1;
        const targetW = Math.max(1, Math.round(vid.videoWidth * scale));
        const targetH = Math.max(1, Math.round(vid.videoHeight * scale));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(vid, 0, 0, targetW, targetH);
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        return decodeRgbaFrameWithZxing(zxingReader, imgData.data, targetW, targetH);
      };

      const scanFrame = async () => {
        if (cancelled) return;
        const vid = videoRef.current;
        if (vid && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          let detectedCode: string | null = null;
          let nativeRan = false;

          if (nativeDetector) {
            nativeRan = true;
            try {
              const results = await nativeDetector.detect(vid);
              const first = results.find(r => r.rawValue && r.rawValue.trim().length > 0);
              detectedCode = first?.rawValue?.trim() || null;
              nativeFailureCount = 0;
              if (detectedCode) {
                consecutiveNativeEmpty = 0;
              } else {
                consecutiveNativeEmpty += 1;
              }
            } catch {
              nativeFailureCount += 1;
              if (nativeFailureCount >= 2) {
                nativeDetector = null;
              }
              detectedCode = decodeWithZxingCanvas(vid);
            }
          }

          if (!detectedCode && (!nativeRan || consecutiveNativeEmpty >= 4)) {
            try {
              detectedCode = decodeWithZxingCanvas(vid);
            } catch {
              // Ignore transient frame decode errors and continue scanning
            }
          }

          if (!cancelled) {
            if (detectedCode) {
              if (dedupRef.current.shouldAccept(detectedCode)) {
                try {
                  const res = await onScanRef.current(detectedCode);
                  if (!cancelled) {
                    setLastFeedback({
                      ok: res.ok,
                      code: detectedCode,
                      message: res.message,
                    });
                    if (res.ok) {
                      setScanCount(c => c + 1);
                    }
                  }
                } catch (scanErr: any) {
                  if (!cancelled) {
                    setLastFeedback({
                      ok: false,
                      code: detectedCode,
                      message: scanErr?.message || `Scan failed for ${detectedCode}`,
                    });
                  }
                }
              }
            } else {
              dedupRef.current.noteEmptyFrame();
            }
          }
        }

        if (!cancelled) {
          loopTimer = setTimeout(scanFrame, 150);
        }
      };

      loopTimer = setTimeout(scanFrame, 150);
    };

    void startCamera();

    const handleVisibility = () => {
      // Only auto-close an already active camera stream when app backgrounds;
      // mobile OS permission dialogs during startup can temporarily hide visibility.
      if (document.visibilityState === 'hidden' && streamRef.current) {
        handleClose();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      if (loopTimer !== null) clearTimeout(loopTimer);
      if (videoMetaHandler && videoRef.current) {
        videoRef.current.removeEventListener('loadedmetadata', videoMetaHandler);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      zxingReader?.reset();
      stopCameraResources();
    };
  }, [isOpen, retryNonce, stopCameraResources, handleClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-[var(--surface)] text-[var(--text)] w-full h-[100dvh] sm:h-auto sm:max-w-lg sm:rounded-xl border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h2 className="text-[15px] font-semibold truncate">{title}</h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {torchSupported && cameraState === 'active' && (
              <button
                type="button"
                onClick={toggleTorch}
                aria-pressed={torchOn}
                className={`h-[36px] px-3 border rounded-lg text-[13px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                  torchOn
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <Flashlight className="w-3.5 h-3.5" />
                <span>{torchOn ? 'Flash On' : 'Flash'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close camera scanner"
              className="h-[36px] px-3 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] rounded-lg text-[13px] font-medium flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        <div className="relative bg-black flex-1 min-h-[300px] sm:min-h-[340px] flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {cameraState === 'active' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="w-full max-w-[280px] aspect-[16/9] border-2 border-white/80 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}

          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-white text-[14px] px-4 text-center">
              Starting rear camera...
            </div>
          )}

          {cameraState === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 text-white p-6 text-center gap-3">
              <AlertTriangle className="w-8 h-8 text-amber-400" />
              <p className="text-[14px] max-w-xs">{cameraError}</p>
              <button
                type="button"
                onClick={() => setRetryNonce(n => n + 1)}
                className="h-[40px] px-4 rounded-lg bg-white text-black text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Camera</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3 safe-area-pb">
          <div className="min-w-0 flex-1">
            {lastFeedback ? (
              <div
                role="status"
                className={`flex items-center gap-1.5 text-[13px] font-medium truncate ${
                  lastFeedback.ok
                    ? 'text-[var(--green)]'
                    : 'text-[var(--status-red)]'
                }`}
              >
                {lastFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">{lastFeedback.message}</span>
              </div>
            ) : (
              <div className="text-[13px] text-[var(--text-secondary)]">
                Point rear camera at a barcode. Scanning stays active for multiple items.
              </div>
            )}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] tabular-nums shrink-0">
            Scanned: {scanCount}
          </div>
        </div>
      </div>
    </div>
  );
};
