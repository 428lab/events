import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Fab,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import RedoIcon from "@mui/icons-material/Redo";
import UndoIcon from "@mui/icons-material/Undo";
import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Deck, DeckContent, DeckElement, DeckForEdit, DeckSlide } from "@eventer/shared";
import { ApiError, api } from "../api/client.js";
import { relativeTime } from "../lib/format.js";
import {
  useUndoDeckAi,
  type IssuedEditDeckAgentToken,
  useDeck,
  useUpdateDeck,
  useUploadDeckImage,
} from "../api/deckHooks.js";
import { DeckCanvas } from "../components/DeckCanvas.js";
import { DeckElementPanel } from "../components/DeckElementPanel.js";
import { DeckLayerList } from "../components/DeckLayerList.js";
import { DeckSlideList } from "../components/DeckSlideList.js";
import { DeckToolbar } from "../components/DeckToolbar.js";
import { DeckExportMenu } from "../components/DeckExportMenu.js";
import { DeckAiEditIssueButton, DeckAiEditLock } from "../components/DeckAiEditPanel.js";
import {
  copyElements,
  expandGroup,
  groupElements,
  newImageElement,
  newSlide,
  newTextElement,
  readSelection,
  toggleSelection,
  ungroupElements,
} from "../lib/deckSlides.js";
import {
  applyPositions,
  copyPage,
  insertAfter,
  mapElementsAt,
  moveZ,
  nudgeByIds,
  patchAt,
  patchById,
  removeAt,
  removeByIds,
  swapAt,
  toBack,
  toFront,
} from "../lib/editor/collection.js";
import type {
  DeckElementCommands,
  DeckSlideCommands,
} from "../lib/deckSlides.js";
import { ensureDeckFonts } from "../lib/deckFonts.js";
import { creatorLanguage } from "../i18n/creatorLanguage.js";
import { prepareLoadedContent, withDeckPositions } from "../lib/deckPositions.js";
import { useDeckSave } from "../lib/useDeckSave.js";
import { useDeckSync } from "../lib/useDeckSync.js";
import { DeckPresenceList, peerOutlinesOn } from "../components/DeckPresence.js";
import { useDeckLeaveWarning } from "../lib/useDeckLeaveWarning.js";
import { useDeckOgImage } from "../lib/useDeckOgImage.js";
import { ShareButton } from "../components/ShareButton.js";
import { useEditorHistory } from "../lib/editor/useEditorHistory.js";
import { useEditorKeyboard } from "../lib/editor/useEditorKeyboard.js";
import { useImagePicker } from "../lib/editor/useImagePicker.js";

/**
 * スライドの編集画面。
 *
 * ここが持つのは「いま何を編集しているか」（開いているページ・選んでいる要素）と、
 * 各部への結線だけ。中身を変える式は lib/deckSlides.ts に純粋な関数として置き、
 * 履歴・自動保存・キーボード・画像の差し込みは lib/editor/ にまとめてある
 * （ライブ配信セットの編集画面と同じ仕掛けなので、契約を2つ持たない）。
 */
/** 横幅の広い画面で3つの列を画面上に留める位置（px）。上のバーは流れていくので、画面の上端から少し空ける */
const STICKY_TOP = 16;
const STICKY_COLUMN = { position: { md: "sticky" }, top: { md: STICKY_TOP } } as const;

export function DeckEditorPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const { data: deckData, isLoading, isError, error: loadError } = useDeck(id);
  const deck = deckData as DeckForEdit | undefined;
  const update = useUpdateDeck(id);
  const upload = useUploadDeckImage(id);
  // 作成済みのスライドを AI に直してもらう（docs/agent-deck-token.md §4c）。平文のトークンはこの画面の state にだけ置く
  const [aiIssued, setAiIssued] = useState<IssuedEditDeckAgentToken | null>(null);
  const undoAi = useUndoDeckAi(id);

  const [title, setTitle] = useState("");
  const titleRef = useRef(title);
  titleRef.current = title;
  const [content, setContent] = useState<DeckContent | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  /** 指で操作する端末向けの複数選択モード。ON の間はタップが追加選択になる */
  const [multiSelect, setMultiSelect] = useState(false);
  const loaded = useRef(false);
  /** 打っている文字欄のページ（同時編集の保留に使う） */
  const slideFocus = useRef<string | null>(null);

  const history = useEditorHistory<DeckContent>({
    content,
    setContent,
    // 戻した先に無い要素を選んだままにしない
    onRestore: () => setSelectedIds([]),
  });

  useEffect(() => {
    if (!deck || loaded.current) return;
    // 並びは位置キー pos が正。持たないもの（導入前・取り込み・AI が書いたもの）にだけ振る
    const initial = prepareLoadedContent(deck.content);
    setTitle(deck.title);
    setContent(initial);
    history.reset(initial);
    // 使われている書体を先に読み込む。描いてから差し替わると位置がずれて見える
    ensureDeckFonts(deck.content);
    loaded.current = true;
    // history は ref だけを触るので、毎レンダの作り直しでは追わない
  }, [deck]);

  // 保存は読み込んだ（最後に保存できた）版を添える。その間にほかのメンバー・別のタブ・AI が
  // 保存していたら 409 deck_conflict になり、自動保存はそこで止まる（黙って上書きしない）
  const baseRevision = useRef<number | undefined>(undefined);
  const [lastSaved, setLastSaved] = useState<{ name: string; at: number } | null>(null);
  useEffect(() => {
    if (!deck) return;
    if (baseRevision.current === undefined) baseRevision.current = deck.revision;
    if (lastSaved === null && deck.lastSavedBy) setLastSaved({ name: deck.lastSavedBy.name, at: deck.updatedAt });
  }, [deck]);
  // チームのスライドの同時編集（docs/team-deck-live-sync.md）。設定が無ければ（機能オフ・個人のデッキ）何もしない
  const [focusedText, setFocusedText] = useState<string | null>(null);
  const [syncLost, setSyncLost] = useState<false | "lost" | "agent_writing">(false);
  const doc = content ? { title, content } : null;
  const docRef = useRef<{ title: string; content: DeckContent } | null>(null);
  if (!docRef.current || docRef.current.title !== title || docRef.current.content !== content) docRef.current = doc;
  const [savedRevision, setSavedRevision] = useState<number | undefined>(undefined);
  // 心拍で送る「いま選んでいるもの」（§6.4）。ページの id は描いているページから取る
  const presenceSlideId = content ? content.slides[Math.min(slideIdx, content.slides.length - 1)]?.id ?? null : null;
  const presence = useMemo(
    () => (content ? { selected: selectedIds, slideId: presenceSlideId, ...(focusedText ? { editingText: focusedText } : {}) } : null),
    [Boolean(content), selectedIds, presenceSlideId, focusedText],
  );
  const sync = useDeckSync({
    deckId: id,
    config: deck?.sync,
    presence,
    savedRevision,
    // ほかのメンバーの保存を心拍で知った（「最後に保存」の表示だけ。baseRevision には使わない §7.6）
    onPeerSaved: (name, revision) => {
      if (revision > (baseRevision.current ?? 0)) setLastSaved({ name, at: Date.now() });
    },
    doc: docRef.current,
    focused: focusedText && slideFocus.current ? { slideId: slideFocus.current, elementId: focusedText } : null,
    onRemote: (next, apply) => {
      // 受け取った変更・合わせた結果は、それだけでは保存しない（§7.6）。state へ入れるのと同じ値を先に渡す。
      // タイトルは前後の空白を除いて同じなら、打っている途中の手元の文字を残す
      const nextTitle = titleRef.current.trim() === next.title.trim() ? titleRef.current : next.title;
      savingRef.current?.acceptRemote(nextTitle, next.content);
      history.setContentFromRemote(next.content, apply);
      setTitle(nextTitle);
    },
    onRevision: (revision) => {
      baseRevision.current = revision;
    },
    revision: () => baseRevision.current,
    onLost: (reason) => setSyncLost(reason ?? "lost"),
  });
  const saveDeck = async (value: { title: string; content: DeckContent }) => {
    // 最後の守り: 配列の順と pos の順が食い違っていたら、配列の順から pos を振り直して送る
    const slidesToSave = withDeckPositions(value.content.slides);
    const contentToSave = slidesToSave === value.content.slides ? value.content : { ...value.content, slides: slidesToSave };
    const mark = sync.markSaveStart();
    const saved = await update.mutateAsync({ ...value, content: contentToSave, baseRevision: baseRevision.current });
    baseRevision.current = saved.revision;
    setSavedRevision(saved.revision);
    if (saved.lastSavedBy) setLastSaved({ name: saved.lastSavedBy.name, at: saved.updatedAt });
    sync.saved(mark, (saved as Deck & { syncVersion?: number | null }).syncVersion);
    return saved;
  };
  const saving = useDeckSave(title, content, saveDeck, { rebase: sync.rebase });
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const conflict = conflictOf(saving.error);
  const saveRejected = saving.error instanceof ApiError && saving.error.status === 400;
  const [copied, setCopied] = useState(false);
  const reloadLatest = async () => {
    const latest = await api.get<Deck>(`/decks/${id}`);
    const latestContent = prepareLoadedContent(latest.content);
    baseRevision.current = latest.revision;
    saving.reset(latest.title, latestContent);
    setTitle(latest.title);
    setContent(latestContent);
    history.reset(latestContent);
    sync.reset({ title: latest.title, content: latestContent });
    setSelectedIds([]);
    setSlideIdx(0);
    setLastSaved(latest.lastSavedBy ? { name: latest.lastSavedBy.name, at: latest.updatedAt } : null);
    setCopied(false);
  };
  useDeckLeaveWarning(saving.revision > 0 && !saving.saved, t("deckImport.leave"));
  // 共有したときの OG 画像（1枚目）。保存済みの1枚目が変わったときだけ作り直す（docs/slide-editor.md「共有リンクと OG 画像」）
  useDeckOgImage({
    deckId: id,
    enabled: Boolean(deck) && !conflict,
    saved: saving.saved,
    content,
    ogImageVersion: deck?.ogImageVersion,
    ogImageSlide: deck?.ogImageSlide,
  });

  // AI に直してもらっている間（423）から戻ったら（取り消した・期限が切れた）、AI が書いた中身を読み直す。
  // 読み込み済みの古い中身のままだと、AI の版より前の版で保存して 409 になる（黙って上書きもしない）
  const aiLocked = agentLockOf(loadError)?.scope === "deck" && isError;
  const wasAiLocked = useRef(false);
  useEffect(() => {
    if (aiLocked) { wasAiLocked.current = true; return; }
    if (wasAiLocked.current && deck) {
      wasAiLocked.current = false;
      setAiIssued(null);
      void reloadLatest();
    }
    // reloadLatest は毎レンダ作り直すが、中身は ref と state の更新だけ
  }, [aiLocked, deck]);

  const picker = useImagePicker(upload.mutateAsync);

  // ここから下は content が無い間も素通りできる形にしておく
  // （フックを早期 return より後ろに置けないため）
  const slides = content?.slides ?? [];
  const idx = Math.min(slideIdx, slides.length - 1);
  const slide: DeckSlide | undefined = slides[idx];
  slideFocus.current = slide?.id ?? null;
  const els = slide?.elements ?? [];
  const selection = readSelection(els, selectedIds);

  // どの操作のあとも、配列の順に pos を合わせる（足した・写した・動かしたものだけ pos が変わる）。
  // 並べ替えは「動かしたものの pos を書き換える」になる（docs/team-deck-live-sync.md §5.2）
  const editSlides = (fn: (s: DeckSlide[]) => DeckSlide[]) =>
    setContent((c) => {
      if (!c) return c;
      const next = fn(c.slides);
      if (next === c.slides) return c;
      return { ...c, slides: withDeckPositions(next) };
    });
  const editEls = (fn: (arr: DeckElement[]) => DeckElement[]) =>
    editSlides((s) => mapElementsAt(s, idx, fn));

  const selectElement = (elId: string, additive: boolean) => {
    const members = expandGroup(els, elId);
    setSelectedIds(
      additive ? toggleSelection(selectedIds, members) : members,
    );
  };

  const addElement = (el: DeckElement) => {
    editEls((arr) => [...arr, el]);
    setSelectedIds([el.id]);
  };

  const slideCommands: DeckSlideCommands = {
    add: () => {
      editSlides((s) => insertAfter(s, idx, newSlide()));
      setSlideIdx(idx + 1);
      setSelectedIds([]);
    },
    duplicate: () => {
      if (!slide) return;
      editSlides((s) => insertAfter(s, idx, copyPage(slide)));
      setSlideIdx(idx + 1);
    },
    remove: () => {
      if (slides.length <= 1) return;
      editSlides((s) => removeAt(s, idx));
      setSlideIdx(Math.max(0, idx - 1));
      setSelectedIds([]);
    },
    move: (d) => {
      const to = idx + d;
      if (to < 0 || to >= slides.length) return;
      editSlides((s) => swapAt(s, idx, to));
      setSlideIdx(to);
    },
  };

  const elementCommands: DeckElementCommands = {
    patch: (elId, patch) => editEls((arr) => patchById(arr, elId, patch)),
    remove: () => {
      if (selectedIds.length === 0) return;
      // 消したボタンからフォーカスが外れると画面が上へ跳ねるので、位置を戻す
      (document.activeElement as HTMLElement | null)?.blur?.();
      const y = window.scrollY;
      editEls((arr) => removeByIds(arr, selectedIds));
      setSelectedIds([]);
      requestAnimationFrame(() => window.scrollTo(0, y));
    },
    duplicate: () => {
      if (selectedIds.length === 0) return;
      const copies = copyElements(els, selectedIds);
      editEls((arr) => [...arr, ...copies]);
      // 続けて動かせるよう、写した側に選択を移す
      setSelectedIds(copies.map((c) => c.id));
    },
    group: () => {
      if (selectedIds.length < 2) return;
      editEls((arr) => groupElements(arr, selectedIds));
    },
    ungroup: () => editEls((arr) => ungroupElements(arr, selectedIds)),
    toFront: () => editEls((arr) => toFront(arr, selectedIds)),
    toBack: () => editEls((arr) => toBack(arr, selectedIds)),
    moveZ: (elId, dir) => editEls((arr) => moveZ(arr, elId, dir)),
    nudge: (dx, dy) =>
      editEls((arr) => nudgeByIds(arr, selectedIds, dx, dy)),
    moveTo: (moves) => editEls((arr) => applyPositions(arr, moves)),
  };

  useEditorKeyboard({
    undo: history.undo,
    redo: history.redo,
    hasSelection: selectedIds.length > 0,
    remove: elementCommands.remove,
    duplicate: elementCommands.duplicate,
    nudge: elementCommands.nudge,
    group: elementCommands.group,
    canGroup: selectedIds.length >= 2,
  });

  // AI が書いている間（423）は、見つからないではなく、その旨を出す。自分のスライドを AI に直してもらっている
  // ときは、取り消して編集に戻るボタン（と発行直後なら指示文）を出す
  if (isError) {
    const lock = agentLockOf(loadError);
    if (lock?.scope === "deck") {
      return (
        <Stack spacing={2}>
          <Box><Button size="small" component={RouterLink} to="/decks">{t("studio.backToList")}</Button></Box>
          <DeckAiEditLock deckId={id} expiresAt={lock.expiresAt} issued={aiIssued} />
        </Stack>
      );
    }
    return <Typography>{t(isAgentWriting(loadError) ? "studio.deckAgentWriting" : "studio.deckNotFound")}</Typography>;
  }
  if (isLoading || !content)
    return <Typography>{t("common.loading")}</Typography>;

  return (
    <Stack spacing={2}>
      {picker.input}

      {/* 上部バー */}
      <Stack
        direction="row"
        spacing={1}
        alignItems="center"
        flexWrap="wrap"
        useFlexGap
      >
        <Button size="small" component={RouterLink} to="/decks">
          {t("studio.backToList")}
        </Button>
        <TextField
          size="small"
          placeholder={t("studio.deckTitlePlaceholder")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          sx={{ flex: 1, minWidth: 180 }}
        />
        {deck?.team && <Chip size="small" color="primary" variant="outlined" label={t("studio.deckTeamLabel", { name: deck.team.name })} />}
        {sync.peers.length > 0 && <DeckPresenceList peers={sync.peers} />}
        <Typography variant="caption" color="text.secondary">
          {/* ぶつかったときは「保存失敗。再ログイン…」ではなく「未保存」（理由は下の案内に出す） */}
          {t(`deckImport.${conflict ? "unsaved" : saving.status}`)}
          {deck?.team && lastSaved && !conflict && (
            <>{t("common.dotSeparator")}{t("studio.deckLastSaved", { name: lastSaved.name, time: relativeTime(lastSaved.at) })}</>
          )}
        </Typography>
        {saving.status === "editorFailed" && !conflict && <Button onClick={saving.retry}>{t("deckImport.editorRetry")}</Button>}
        {deck && (
          <Button
            size="small"
            variant="outlined"
            component={RouterLink}
            disabled={!saving.saved || upload.isPending}
            to={`/d/${deck.slug}`}
            target="_blank"
          >
            {t("studio.deckPublicViewer")}
          </Button>
        )}
        {/* 共有リンク（/d/:slug）をコピーする。リンクを知っている人はログインせずに見られる */}
        {deck && <ShareButton title={title} url={`${window.location.origin}/d/${deck.slug}`} label={t("studio.deckCopyShareLink")} />}
        {/* 書き出すのは保存済みの中身（公開の取得と同じもの）。未保存のあいだは押せない */}
        {deck && <DeckExportMenu slug={deck.slug} disabled={!saving.saved || upload.isPending} />}
        {/* 自分のスライドを AI に直してもらう（チームのスライドはチームの欄から）。AI は保存済みの中身を読むので、
            未保存のあいだは押せない */}
        {deck && !deck.team && (
          <DeckAiEditIssueButton deckId={id} content={deck.content} disabled={!saving.saved || upload.isPending} onIssued={setAiIssued} />
        )}
      </Stack>

      {/* 「AIの変更を取り消す」: AI が直す前の中身に戻す（オーナー決定 2026-11-28）。戻したら画面も読み直す */}
      {deck?.aiBackupAt != null && !undoAi.isSuccess && (
        <Alert severity="info" action={
          <Button color="inherit" size="small" disabled={undoAi.isPending || !saving.saved} onClick={() => {
            if (!window.confirm(t("deckAgent.undoConfirm"))) return;
            undoAi.mutate(undefined, { onSuccess: () => void reloadLatest() });
          }}>{t("deckAgent.undo")}</Button>
        }>
          {t("deckAgent.undoAvailable", { time: relativeTime(deck.aiBackupAt) })}
        </Alert>
      )}
      {undoAi.isError && <Alert severity="error">{t("deckAgent.undoFailed")}</Alert>}

      {(syncLost === "agent_writing" || isAgentWriting(saving.error)) && <Alert severity="info">{t("studio.deckAgentWriting")}</Alert>}
      {syncLost === "lost" && <Alert severity="info">{t("studio.deckSyncLost")}</Alert>}
      {saveRejected && <Alert severity="error">{t("studio.deckSaveRejected")}</Alert>}
      {slides.length === 0 && (
        <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => editSlides(() => [newSlide()])}>{t("studio.addPage")}</Button>}>
          {t("studio.deckNoPages")}
        </Alert>
      )}
      {conflict && (
        <Alert severity="warning">
          <Stack spacing={1}>
            <Typography variant="body2">
              {conflict.name
                ? t("studio.deckConflict", { name: conflict.name, time: relativeTime(conflict.at) })
                : t("studio.deckConflictUnknown", { time: relativeTime(conflict.at) })}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Button color="inherit" size="small" variant="outlined" onClick={() => void reloadLatest()}>
                {t("studio.deckConflictReload")}
              </Button>
              <Button color="inherit" size="small" onClick={() => {
                void navigator.clipboard?.writeText(JSON.stringify({ title, content }, null, 2)).then(() => setCopied(true));
              }}>
                {copied ? t("studio.deckConflictCopied") : t("studio.deckConflictCopy")}
              </Button>
            </Stack>
          </Stack>
        </Alert>
      )}

      <Typography variant="caption">{t("deckImport.tabs")}</Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-start" }}>
        {/* 横幅の広い画面では、左の列（ページ一覧とレイヤー）を画面の高さに収めて中だけスクロールする。
            3つの列は画面上に留まるので、ページが多くても編集画面が見えなくならない */}
        <Stack spacing={1} sx={{ width: { md: 168 }, flexShrink: 0, ...STICKY_COLUMN, maxHeight: { md: `calc(100vh - ${STICKY_TOP * 2}px)` } }}>
          <DeckSlideList
            slides={slides}
            current={idx}
            onSelect={(j) => {
              setSlideIdx(j);
              setSelectedIds([]);
            }}
            commands={slideCommands}
          />
        </Stack>

        <Box sx={{ flex: 1, minWidth: 0, ...STICKY_COLUMN }}>
          <DeckToolbar
            onAddText={() => addElement(newTextElement(creatorLanguage()))}
            onAddImage={() =>
              picker.pick((url) => addElement(newImageElement(url)))
            }
            background={slide?.background ?? "#ffffff"}
            onBackgroundChange={(color) =>
              editSlides((s) => patchAt(s, idx, { background: color }))
            }
            multiSelect={multiSelect}
            onToggleMultiSelect={() => setMultiSelect((m) => !m)}
            onUndo={history.undo}
            onRedo={history.redo}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
          />
          <DeckCanvas
            slide={slide}
            selection={selection}
            multiSelect={multiSelect}
            commands={elementCommands}
            onSelect={selectElement}
            onSelectOnly={(elId) => setSelectedIds([elId])}
            onSelectNone={() => setSelectedIds([])}
            peerOutlines={slide ? peerOutlinesOn(sync.peers, slide.id) : undefined}
          />
        </Box>

        <Stack spacing={1.5} sx={{ width: { md: 240 }, flexShrink: 0, ...STICKY_COLUMN, maxHeight: { md: `calc(100vh - ${STICKY_TOP * 2}px)` }, overflowY: { md: "auto" } }}>
          {/* レイヤーは選んだ要素の設定のすぐ上に置く。左のページ一覧の下だと、ページが多いと見えないところへ行く */}
          <DeckLayerList
            els={els}
            selectedIds={selectedIds}
            multiSelect={multiSelect}
            onSelect={selectElement}
          />
          <DeckElementPanel
            selection={selection}
            commands={elementCommands}
            pickImage={picker.pick}
            uploading={upload.isPending}
            onTextFocus={setFocusedText}
          />
        </Stack>
      </Stack>

      {/* スマホ用：画面下に固定の Undo/Redo（上部バーが隠れるため） */}
      <Box
        sx={{
          display: { xs: "flex", md: "none" },
          position: "fixed",
          bottom: 16,
          right: 16,
          gap: 1,
          zIndex: (theme) => theme.zIndex.fab,
        }}
      >
        <Fab size="small" onClick={history.undo} disabled={!history.canUndo}>
          <UndoIcon />
        </Fab>
        <Fab size="small" onClick={history.redo} disabled={!history.canRedo}>
          <RedoIcon />
        </Fab>
      </Box>
    </Stack>
  );
}

/** 保存の失敗が「ほかの人が保存していた」(409 deck_conflict) なら、誰がいつ保存したか */
/** AI がチームのスライドを書いている（docs/agent-deck-token.md「チームのスライド」）。サーバーは 423 agent_writing */
function isAgentWriting(error: unknown): boolean {
  return error instanceof ApiError && error.status === 423;
}

/** 423 の応答に付く AI のロック（scope: team ＝チームのスライド／deck ＝自分のスライドを直している） */
function agentLockOf(error: unknown): { expiresAt: number | null; scope: "team" | "deck" } | null {
  if (!isAgentWriting(error)) return null;
  const agent = ((error as ApiError).body as { agent?: { expiresAt?: number; scope?: "team" | "deck" } } | null)?.agent;
  return { expiresAt: agent?.expiresAt ?? null, scope: agent?.scope === "deck" ? "deck" : "team" };
}

function conflictOf(error: unknown): { name: string | null; at: number } | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.body as { error?: string; updatedAt?: number; lastSavedBy?: { name: string } | null } | null;
  if (body?.error !== "deck_conflict") return null;
  return { name: body.lastSavedBy?.name ?? null, at: body.updatedAt ?? Date.now() };
}
