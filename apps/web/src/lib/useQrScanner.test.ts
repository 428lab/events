import { describe, expect, it } from "vitest";
import { centerCrop, QR_CAMERA_CONSTRAINTS, QR_SCAN_FRAME_RATIO } from "./useQrScanner.js";

/** 読み取りの質（オーナー 2026-12-10「使いやすく」）。高めの解像度を頼み、真ん中の枠を切り出して読む */
describe("useQrScanner の読み取り範囲", () => {
  it("背面カメラに高めの解像度を頼む（ideal なので出せない機種は落ちない）", () => {
    expect(QR_CAMERA_CONSTRAINTS).toEqual({
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  });

  it("真ん中の正方形（短辺 × 枠の割合）を切り出し、大きすぎるときは縮めて読む", () => {
    const r = centerCrop(1920, 1080);
    const side = Math.round(1080 * QR_SCAN_FRAME_RATIO);
    expect(r).toMatchObject({ sw: side, sh: side, sx: Math.round((1920 - side) / 2), sy: Math.round((1080 - side) / 2) });
    expect(r.dw).toBe(Math.min(side, 760));
    // 小さい映像はそのまま（拡大しない）
    const small = centerCrop(640, 480);
    expect(small.dw).toBe(Math.round(480 * QR_SCAN_FRAME_RATIO));
  });
});
