import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { QrCodeSvg } from "./BigQrDialog.js";
import type { LoginEventSigner } from "../lib/nostr.js";
import {
  NostrConnectError,
  buildConnectRequest,
  clearSavedSession,
  connectBunker,
  parseBunkerUri,
  loadSavedSession,
  requestSignEvent,
  saveSession,
  waitForConnect,
  type BunkerPointer,
  type NostrConnectSession,
} from "../lib/nostrConnect.js";
import {
  isAndroid,
  startNostrSignerLogin,
  type NostrSignerIntent,
} from "../lib/nostrSignerLogin.js";
import { messageKey, type MessageKey } from "../lib/messageKey.js";

/** 覚えた接続があるときの選択 (choose)、覚えた接続で署名 (saved)、新しくつなぐ (fresh)、
 * 貼った bunker:// の URI でつなぐ (bunker) */
type Mode = "choose" | "saved" | "fresh" | "bunker";

type Phase =
  | { kind: "starting" }
  | { kind: "choose" }
  | { kind: "saved" }
  | { kind: "connect"; uri: string }
  | { kind: "bunker" }
  | { kind: "sign" }
  // 訳す前の形で持ち、表示するときに訳す (#369)
  | { kind: "error"; message: MessageKey };

/** タッチ操作の端末（スマホ）ならボタンを主に、それ以外（PC）なら QR を主に出す */
function isCoarsePointer(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    Boolean(window.matchMedia("(pointer: coarse)")?.matches)
  );
}

/**
 * 署名アプリ（Amber など）で Nostr ログイン・連携するシート (D-NOSTR-SIGNER)。
 *
 * 前回つないだ署名アプリを覚えていれば、開いた時点では何も頼まず、
 * 「前回の署名アプリで」「Amber で（Android）」「別の署名アプリでつなぐ」を選ばせる。
 * 自動で頼むと、裏で署名する署名アプリ（Amethyst など）が先に済ませてしまい、
 * どの方法で入ったのか分からず、ほかの方法も選べなかったため。
 * 「前回の署名アプリで」の応答が無い・断られたら覚えた接続を消し、
 * `nostrconnect://`（ボタンと QR）でつなぎ直す画面に切り替える。
 * 覚えていなければ、開いた時点で `nostrconnect://` の待ちを始める。
 *
 * `submit` はお題への署名とサーバーへの送信（`signLoginChallenge`）。
 * 署名アプリ以外の失敗（サーバーで弾かれた等）は `onFailed` で呼び出し元に返す。
 *
 * Android では、いちばん上に Amber を直接呼ぶ（NIP-55）ボタンを出す（PR-B）。
 * リレーを使わず、署名して戻ってくる先は `/login/nostr-signer`。`intent` は、
 * 戻ってきたあとにログインか連携かを分けるためのもの。
 */
export function NostrConnectSheet({
  title,
  intent,
  submit,
  onDone,
  onFailed,
  onClose,
}: {
  title: string;
  intent: NostrSignerIntent;
  submit: (sign: LoginEventSigner) => Promise<void>;
  onDone: () => void;
  onFailed: (error: unknown) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>(() =>
    loadSavedSession() ? "choose" : "fresh",
  );
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>(() =>
    mode === "choose" ? { kind: "choose" } : { kind: "starting" },
  );
  const [coarse] = useState(isCoarsePointer);
  const [android] = useState(isAndroid);
  const [amberBusy, setAmberBusy] = useState(false);
  const [amberError, setAmberError] = useState(false);
  // bunker:// の URI を貼ってつなぐ入口。開いたときは閉じておく（QR とボタンが主）
  const [bunkerOpen, setBunkerOpen] = useState(false);
  const [bunkerInput, setBunkerInput] = useState("");
  const [bunkerInvalid, setBunkerInvalid] = useState(false);
  const [bunker, setBunker] = useState<BunkerPointer | null>(null);

  const startBunker = () => {
    const pointer = parseBunkerUri(bunkerInput);
    if (!pointer) {
      setBunkerInvalid(true);
      return;
    }
    setBunkerInvalid(false);
    setBunker(pointer);
    setMode("bunker");
    setAttempt((n) => n + 1);
  };

  // お題を取って Amber に移る。移ったらこのページは離れるので、戻すのは失敗のときだけ
  const openAmber = async () => {
    setAmberError(false);
    setAmberBusy(true);
    try {
      await startNostrSignerLogin(intent);
    } catch {
      setAmberError(true);
      setAmberBusy(false);
    }
  };

  useEffect(() => {
    if (mode === "choose") {
      setPhase({ kind: "choose" });
      return;
    }
    const ac = new AbortController();
    const saved = mode === "saved" ? loadSavedSession() : null;
    const pointer = mode === "bunker" ? bunker : null;
    let connecting = false;
    const run = async () => {
      try {
        let session: NostrConnectSession;
        if (saved) {
          setPhase({ kind: "saved" });
          session = saved;
        } else if (pointer) {
          setPhase({ kind: "bunker" });
          connecting = true;
          session = await connectBunker(pointer, { signal: ac.signal });
          connecting = false;
          setPhase({ kind: "sign" });
        } else {
          const req = buildConnectRequest(window.location.origin);
          setPhase({ kind: "connect", uri: req.uri });
          connecting = true;
          session = await waitForConnect(req, { signal: ac.signal });
          connecting = false;
          setPhase({ kind: "sign" });
        }
        await submit((template) =>
          requestSignEvent(session, template, { signal: ac.signal }),
        );
        saveSession(session);
        onDone();
      } catch (e) {
        if (ac.signal.aborted) return;
        if (e instanceof NostrConnectError) {
          if (saved) {
            // 前回の接続が使えなかった。忘れて、つなぎ直す画面にする
            clearSavedSession();
            setMode("fresh");
            return;
          }
          setPhase({
            kind: "error",
            message: messageKey(
              e.code === "timeout"
                ? connecting
                  ? "login.signerTimeout"
                  : "login.signerSignTimeout"
                : e.code === "rejected"
                  ? "login.signerRejected"
                  : "login.signerRelayFailed",
            ),
          });
          return;
        }
        onFailed(e);
      }
    };
    void run();
    return () => ac.abort();
    // submit / onDone / onFailed は呼び出し元で毎回作り直されるが、やり直しの
    // きっかけにはしない（始め直すのは開いたとき・もう一度・別の署名アプリ）
  }, [mode, attempt]);

  const useAnother = () => {
    clearSavedSession();
    setMode("fresh");
  };

  const bunkerForm = (
    <Box sx={{ width: "100%" }}>
      {!bunkerOpen ? (
        <Button variant="text" size="small" onClick={() => setBunkerOpen(true)}>
          {t("login.signerBunkerOpen")}
        </Button>
      ) : (
        <Stack spacing={1}>
          <TextField
            size="small"
            fullWidth
            autoComplete="off"
            label={t("login.signerBunkerLabel")}
            placeholder="bunker://…"
            value={bunkerInput}
            error={bunkerInvalid}
            helperText={bunkerInvalid ? t("login.signerBunkerInvalid") : t("login.signerBunkerHint")}
            onChange={(e) => {
              setBunkerInput(e.target.value);
              setBunkerInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") startBunker();
            }}
          />
          <Button variant="outlined" disabled={!bunkerInput.trim()} onClick={startBunker}>
            {t("login.signerBunkerConnect")}
          </Button>
        </Stack>
      )}
    </Box>
  );

  const amberButton = android && (
    <>
      <Button
        variant="contained"
        size="large"
        fullWidth
        disabled={amberBusy}
        onClick={openAmber}
      >
        {t(intent === "link" ? "login.signerAmberLink" : "login.signerAmberLogin")}
      </Button>
      <Typography variant="body2" color="text.secondary" textAlign="center">
        {t("login.signerAmberHint")}
      </Typography>
      {amberError && (
        <Alert severity="warning" sx={{ width: "100%" }}>
          {t("login.signerAmberFailed")}
        </Alert>
      )}
    </>
  );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {phase.kind === "choose" && (
          <Stack spacing={2} alignItems="center" sx={{ py: 1 }}>
            <Button
              variant="contained"
              size="large"
              fullWidth
              onClick={() => setMode("saved")}
            >
              {t(intent === "link" ? "login.signerUseSavedLink" : "login.signerUseSaved")}
            </Button>
            {amberButton}
            <Button variant="outlined" fullWidth onClick={useAnother}>
              {t("login.signerUseAnother")}
            </Button>
          </Stack>
        )}

        {phase.kind === "saved" && (
          <Stack spacing={2} alignItems="center" sx={{ py: 1 }}>
            <CircularProgress size={32} />
            <Typography textAlign="center">
              {t("login.signerSavedWaiting")}
            </Typography>
            <Typography variant="body2" color="text.secondary" textAlign="center">
              {t("login.signerSavedHint")}
            </Typography>
          </Stack>
        )}

        {phase.kind === "connect" && (
          <Stack spacing={2} alignItems="center" sx={{ py: 1 }}>
            {amberButton}
            {coarse && (
              <Button
                variant={android ? "outlined" : "contained"}
                size={android ? "medium" : "large"}
                fullWidth
                href={phase.uri}
              >
                {t(android ? "login.signerOtherApp" : "login.signerOpenApp")}
              </Button>
            )}
            <Box sx={{ width: coarse ? 160 : 240, maxWidth: "100%" }}>
              <QrCodeSvg url={phase.uri} label={t("login.signerQrLabel")} />
            </Box>
            <Typography variant="body2" color="text.secondary" textAlign="center">
              {coarse ? t("login.signerReturnHint") : t("login.signerQrHint")}
            </Typography>
            {!coarse && (
              <Button variant="text" size="small" href={phase.uri}>
                {t("login.signerOpenApp")}
              </Button>
            )}
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={16} />
              <Typography variant="body2">{t("login.signerWaiting")}</Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" textAlign="center">
              {t("login.signerAppRequired")}
            </Typography>
            {bunkerForm}
          </Stack>
        )}

        {phase.kind === "bunker" && (
          <Stack spacing={2} alignItems="center" sx={{ py: 1 }}>
            <CircularProgress size={32} />
            <Typography textAlign="center">{t("login.signerBunkerWaiting")}</Typography>
          </Stack>
        )}

        {phase.kind === "sign" && (
          <Stack spacing={2} alignItems="center" sx={{ py: 1 }}>
            <CircularProgress size={32} />
            <Typography textAlign="center">
              {t("login.signerApproveSign")}
            </Typography>
          </Stack>
        )}

        {phase.kind === "error" && (
          <Alert severity="warning">{t(phase.message.key, phase.message.params)}</Alert>
        )}
      </DialogContent>
      <DialogActions>
        {phase.kind === "saved" && (
          <Button onClick={useAnother}>{t("login.signerUseAnother")}</Button>
        )}
        {phase.kind === "error" && (
          <Button
            variant="contained"
            onClick={() => {
              // bunker で失敗したら、QR の画面に戻して URI を貼り直せるようにする
              if (mode === "bunker") {
                setBunkerOpen(true);
                setMode("fresh");
              }
              setAttempt((n) => n + 1);
            }}
          >
            {t("common.retry")}
          </Button>
        )}
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </DialogActions>
    </Dialog>
  );
}
