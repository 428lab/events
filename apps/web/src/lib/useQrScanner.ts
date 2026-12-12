import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 背面カメラを起動して QR を読み続ける (#154 → #704)。
 * 受付リーダー（CheckinPage）と出会いのQR画面（BigQrDialog）で共通に使う。
 * デコードはネイティブ BarcodeDetector を優先し、無ければ jsQR にフォールバックする。
 *
 * - onDecode は ref 経由で最新を呼ぶ（効果の依存に入れると、呼び出し側の再描画のたびに
 *   カメラが止まって開き直しになる）
 * - pausedRef.current が true の間はデコードしない（結果表示中など）
 * - enabled が false になったら・アンマウントしたらカメラを止める
 */

/** BarcodeDetector の最小型（TS の lib.dom にまだ無い） */
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
interface BarcodeDetectorCtor {
  new (options?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

export function useQrScanner({
  enabled,
  onDecode,
  pausedRef,
}: {
  enabled: boolean;
  onDecode: (text: string) => void;
  pausedRef?: { readonly current: boolean };
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 文言は呼び出し側で決める。ここでは使えなかったことだけ持つ
  const [cameraError, setCameraError] = useState(false);
  // ライトが使えるカメラか・いま点いているか
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const torchOnRef = useRef(false);

  const onDecodeRef = useRef(onDecode);
  onDecodeRef.current = onDecode;
  const pausedRefRef = useRef(pausedRef);
  pausedRefRef.current = pausedRef;

  // カメラ起動＋デコードループ（約10fps）
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    setCameraError(false);

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia(QR_CAMERA_CONSTRAINTS);
      } catch {
        if (!cancelled) setCameraError(true);
        return;
      }
      if (cancelled || !videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = videoRef.current;
      video.srcObject = stream;
      // ライト（Android の Chrome など、カメラが torch を持つときだけ）。iPhone のブラウザは持たない
      const track = stream.getVideoTracks?.()[0] ?? null;
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (caps.torch && track) {
        trackRef.current = track;
        setTorchAvailable(true);
      }
      await video.play().catch(() => undefined);

      // ネイティブ BarcodeDetector（対応環境）を優先。無ければ jsQR を遅延読み込み
      let detector: BarcodeDetectorLike | null = null;
      const Ctor = (window as { BarcodeDetector?: BarcodeDetectorCtor })
        .BarcodeDetector;
      if (Ctor) {
        try {
          const formats = (await Ctor.getSupportedFormats?.()) ?? [];
          if (formats.includes("qr_code")) {
            detector = new Ctor({ formats: ["qr_code"] });
          }
        } catch {
          detector = null;
        }
      }
      const jsQR = detector ? null : (await import("jsqr")).default;
      if (cancelled) return;

      let tick = 0;
      timer = window.setInterval(async () => {
        if (pausedRefRef.current?.current) return;
        const v = videoRef.current;
        if (!v || v.readyState < 2 || !v.videoWidth) return;
        let text: string | null = null;
        if (detector) {
          try {
            const codes = await detector.detect(v);
            text = codes[0]?.rawValue ?? null;
          } catch {
            text = null;
          }
        } else if (jsQR && canvasRef.current) {
          // 画面の真ん中（読み取りの枠）を切り出して高めの解像度で読む。少し離れた小さな QR も読める。
          // 枠の外に QR がある受付などのため、1回おきに全体も（縮小して）読む
          const canvas = canvasRef.current;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          tick += 1;
          const rect = tick % 2 === 1 ? centerCrop(v.videoWidth, v.videoHeight) : fullFrame(v.videoWidth, v.videoHeight);
          canvas.width = rect.dw;
          canvas.height = rect.dh;
          ctx.drawImage(v, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.dw, rect.dh);
          const img = ctx.getImageData(0, 0, rect.dw, rect.dh);
          const code = jsQR(img.data, img.width, img.height, {
            inversionAttempts: "dontInvert",
          });
          text = code?.data ?? null;
        }
        if (text && !cancelled) onDecodeRef.current(text);
      }, 100);
    })();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
      setTorchAvailable(false);
      setTorchOn(false);
    };
  }, [enabled]);

  const toggleTorch = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOnRef.current;
    void track
      .applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      .then(() => {
        torchOnRef.current = next;
        setTorchOn(next);
      })
      .catch(() => undefined);
  }, []);

  return { videoRef, canvasRef, cameraError, torchAvailable, torchOn, toggleTorch };
}

/** 背面カメラを高めの解像度で頼む（ideal なので、出せない機種はそのまま出せる解像度になる）。
 * 既定のままだと 640x480 になる機種があり、少し離れると QR のマスが潰れて読めない */
export const QR_CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: false,
};

/** 読み取りの枠（短辺の70%の正方形）。画面の枠表示（QrScanFrame）と同じ割合 */
export const QR_SCAN_FRAME_RATIO = 0.7;
/** 切り出しを読むときの一辺（px）。大きいほど細かい QR まで読めるが重い */
const CROP_DECODE_PX = 760;
/** 全体を読むときの長辺（px） */
const FULL_DECODE_PX = 640;

type Rect = { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number };

/** 映像の真ん中の正方形（短辺 × QR_SCAN_FRAME_RATIO）を CROP_DECODE_PX 以下にして読む範囲 */
export function centerCrop(w: number, h: number): Rect {
  const side = Math.round(Math.min(w, h) * QR_SCAN_FRAME_RATIO);
  const d = Math.min(side, CROP_DECODE_PX);
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), sw: side, sh: side, dw: d, dh: d };
}

function fullFrame(w: number, h: number): Rect {
  const scale = Math.min(1, FULL_DECODE_PX / Math.max(w, h));
  return { sx: 0, sy: 0, sw: w, sh: h, dw: Math.round(w * scale), dh: Math.round(h * scale) };
}
