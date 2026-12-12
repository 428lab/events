/**
 * 出会いのQRを「読めた」「読まれた」ことを、その瞬間に知らせる（オーナー 2026-12-10「使いやすく」）。
 *
 * - 振動: Android のブラウザは navigator.vibrate で震える。iPhone のブラウザには無いので何もしない
 * - 光: 画面を白く一瞬光らせる（呼ぶ側の FlashOverlay）。動きを減らす設定では光らせない
 * - 音: 短い「ピッ」。カメラを開く・QR を見せるボタンを押した後なので、ブラウザの自動再生の制限に掛からない。
 *   鳴らせない環境（AudioContext が無い・止められている）では黙る
 */

/** 振動の長さ（ms）。短く1回 */
const VIBRATE_MS = 60;
/** 音の高さ・長さ・大きさ。会場で周りに響かない控えめな音 */
const BEEP_HZ = 1760;
const BEEP_MS = 90;
const BEEP_GAIN = 0.06;

let audio: AudioContext | null = null;

function beep(): void {
  try {
    const Ctor = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audio ??= new Ctor();
    if (audio.state === "suspended") void audio.resume();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = BEEP_HZ;
    gain.gain.value = BEEP_GAIN;
    osc.connect(gain).connect(audio.destination);
    const t = audio.currentTime;
    osc.start(t);
    osc.stop(t + BEEP_MS / 1000);
  } catch {
    /* 鳴らせなくても読み取りは続ける */
  }
}

/** 読めた・読まれた瞬間に呼ぶ。振動と音（光は呼ぶ側が FlashOverlay で出す） */
export function meetFeedback(): void {
  navigator.vibrate?.(VIBRATE_MS);
  beep();
}

/** 光らせてよいか（動きを減らす設定では光らせない） */
export function flashAllowed(): boolean {
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
