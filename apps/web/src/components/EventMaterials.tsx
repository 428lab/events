import { useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CollectionsBookmarkOutlinedIcon from "@mui/icons-material/CollectionsBookmarkOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { useTranslation } from "react-i18next";
import type { ScheduleItem, TalkMaterial } from "@eventer/shared";
import { useMe } from "../api/hooks.js";
import { useEventSchedule } from "../api/eventScheduleHooks.js";
import { useTalkMaterialMutations, useTalkMaterials } from "../api/talkMaterialHooks.js";
import { MaterialEditDialog } from "./MaterialEditDialog.js";
import { TalkMaterialDialog } from "./TalkMaterialDialog.js";
import { UserLink } from "./UserLink.js";

/** 一覧の1枚（コマの資料・コマに紐付けたスライド・参加者が出した資料を同じ形にそろえる） */
interface MaterialCard {
  key: string;
  title: string;
  url: string;
  thumbnail: string;
  /** events lab のスライドは同じタブで開く（/d/:slug） */
  internal: boolean;
  speaker: { username: string; name: string; avatarUrl: string | null } | null;
  speakerName: string;
  /** コマ由来なら、そのコマ（印と登壇者本人の資料 URL 編集に使う） */
  item: ScheduleItem | null;
  /** 参加者が出した資料なら、その資料（直す・消す・枠に付けるに使う） */
  posted: TalkMaterial | null;
}

/** 同じ資料を2回出さないための比べ方（自分のサイトのスライドは /d/:slug にそろえ、
 * 末尾の / とクエリ・ハッシュは無視する） */
function sameUrl(a: string, b: string): boolean {
  const norm = (u: string) => (internalDeckPath(u) ?? u).replace(/[?#].*$/, "").replace(/\/+$/, "");
  return norm(a) === norm(b);
}

/** 自分のサイトの /d/:slug（スライド）なら、同じタブで開ける相対パスにする */
function internalDeckPath(url: string): string | null {
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    return /^\/d\/[^/]+$/.test(parsed.pathname) ? parsed.pathname : null;
  } catch {
    return null;
  }
}

/**
 * 発表資料の欄 (#149 → docs/talk-materials.md)。次の3つを1つの一覧にして、OG サムネ付きのカードで出す。
 * - タイムテーブルのコマの資料 URL
 * - 登壇者がコマに紐付けた events lab のスライド（#571。タップでスライドを開く）
 * - 参加者が各自出した資料（飛び込みLTなど。参加確定なら誰でも出せる）
 *
 * 資料が1つも無くても、自分が出せるなら「発表資料を出す」と一緒に欄を出す（オーナー 2026-11-29
 * 「登壇資料がどこにあるか見つけられなかった」）。イベントページではタイムテーブルのすぐ下に置き、
 * `id="materials"` で飛べるようにする。
 */
export function EventMaterials({ eventId, showManagementActions = true }: { eventId: string; showManagementActions?: boolean }) {
  const { t } = useTranslation();
  const { data } = useEventSchedule(eventId);
  const { data: talk } = useTalkMaterials(eventId);
  const { remove, attach } = useTalkMaterialMutations(eventId);
  const { data: me } = useMe();
  const [editing, setEditing] = useState<ScheduleItem | null>(null);
  const [posting, setPosting] = useState<TalkMaterial | "new" | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; material: TalkMaterial } | null>(null);
  const [attachMenu, setAttachMenu] = useState<{ anchor: HTMLElement; material: TalkMaterial } | null>(null);

  // Filter for display only; never change the shared schedule query.
  const slots = (data?.items ?? []).filter((it) =>
    showManagementActions || (it.visibility !== "staff" && it.placement !== "unassigned"));
  const cards: MaterialCard[] = [];
  for (const it of slots) {
    const speaker = it.speaker
      ? { username: it.speaker.username, name: it.speaker.globalName ?? it.speaker.username, avatarUrl: it.speaker.avatarUrl }
      : null;
    if (it.materialUrl !== "") {
      cards.push({ key: `m-${it.id}`, title: it.title, url: it.materialUrl, thumbnail: it.materialOgImage,
        internal: internalDeckPath(it.materialUrl) !== null, speaker, speakerName: it.speakerName, item: it, posted: null });
    }
    const deck = it.liveDeck;
    if (deck) {
      const path = `/d/${encodeURIComponent(deck.slug)}`;
      // 資料 URL が同じスライドを指していれば1枚にまとめる
      if (it.materialUrl !== "" && internalDeckPath(it.materialUrl) === path) continue;
      cards.push({ key: `d-${it.id}`, title: it.title, url: path,
        thumbnail: deck.ogImageVersion ? `/api/decks/${deck.id}/og-image?v=${deck.ogImageVersion}` : "",
        internal: true, speaker, speakerName: it.speakerName, item: it, posted: null });
    }
  }
  for (const m of talk?.materials ?? []) {
    // コマに付けて、そのコマの資料と同じものになっていれば1枚にまとめる
    if (cards.some((c) => c.item && sameUrl(c.url, m.url))) continue;
    cards.push({ key: `p-${m.id}`, title: m.title, url: internalDeckPath(m.url) ?? m.url, thumbnail: m.ogImage,
      internal: internalDeckPath(m.url) !== null,
      speaker: { username: m.poster.username, name: m.poster.name, avatarUrl: m.poster.avatarUrl },
      speakerName: "", item: null, posted: m });
  }
  const canPost = Boolean(talk?.canPost);
  const canManage = Boolean(talk?.canManage);
  if (cards.length === 0 && !canPost) return null;
  const attachable = slots.filter((it) => it.visibility === "public" && it.placement !== "unassigned");

  return (
    <Card variant="outlined" id="materials" sx={{ scrollMarginTop: 16 }}>
      <CardContent>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
          <Typography variant="h6" sx={{ display: "flex", alignItems: "center", gap: 0.75, flex: 1 }}>
            <CollectionsBookmarkOutlinedIcon fontSize="small" />
            {t("talkMaterials.section")}
          </Typography>
          {canPost && (
            <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => setPosting("new")}>
              {t("talkMaterials.post")}
            </Button>
          )}
        </Box>

        {cards.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {t("talkMaterials.empty")}
          </Typography>
        )}

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
            gap: 1.5,
          }}
        >
          {cards.map((card) => {
            const it = card.item;
            const isOwnSlot = Boolean(me && it?.speaker && it.speaker.id === me.id && card.key.startsWith("m-"));
            const m = card.posted;
            const canEditPosted = Boolean(m && (m.mine || canManage));
            return (
              <Card
                key={card.key}
                variant="outlined"
                sx={{
                  position: "relative",
                  transition: "border-color 0.15s",
                  "&:hover": { borderColor: "text.secondary" },
                }}
              >
                {/* カード全体を資料へのリンクにする（a のネストを避ける stretched link）。
                    events lab のスライドは同じタブ、ほかのサイトは新しいタブ */}
                <Box
                  component="a"
                  href={card.url}
                  {...(card.internal ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                  aria-label={t("eventForm.materialOpen", { title: card.title })}
                  sx={{ position: "absolute", inset: 0, zIndex: 1 }}
                />
                {/* サムネイル（OG画像が無ければプレースホルダー） */}
                <Box
                  sx={{
                    position: "relative",
                    aspectRatio: "16 / 10",
                    bgcolor: "action.hover",
                    overflow: "hidden",
                  }}
                >
                  <DescriptionOutlinedIcon
                    sx={{
                      fontSize: 40,
                      color: "text.disabled",
                      position: "absolute",
                      top: "50%",
                      left: "50%",
                      transform: "translate(-50%, -50%)",
                    }}
                  />
                  {card.thumbnail ? (
                    <Box
                      component="img"
                      src={card.thumbnail}
                      alt=""
                      loading="lazy"
                      // 第三者ホストへの参照なのでリファラは送らない。読込失敗時はプレースホルダに戻す
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = "none";
                      }}
                      sx={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                      }}
                    />
                  ) : null}
                </Box>
                <Box sx={{ p: 1.25 }}>
                  {/* 裏方（準備・片付けなど）はサーバーが staff にしか返さない。
                      届いた側にはそうと分かる印を出す（一覧と同じ文言 #383） */}
                  {it?.visibility === "staff" && (
                    <Chip
                      size="small"
                      variant="outlined"
                      icon={<LockOutlinedIcon sx={{ fontSize: 13 }} />}
                      label={t("schedule.staffOnlyChip")}
                      sx={{ height: 18, fontSize: "0.7rem", mb: 0.5, mr: 0.5 }}
                    />
                  )}
                  {/* 未割り当て（ネタ出し中）はサーバーが staff にしか返さない (#338) */}
                  {it?.placement === "unassigned" && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={t("schedule.unassignedChip")}
                      sx={{ height: 18, fontSize: "0.7rem", mb: 0.5 }}
                    />
                  )}
                  {/* 非公開の配信スライド（運営が公開していない）は、運営と担当者本人にだけ届く。そうと分かる印を出す */}
                  {card.key.startsWith("d-") && it?.liveDeckPublic === false && (
                    <Chip
                      size="small"
                      variant="outlined"
                      icon={<LockOutlinedIcon sx={{ fontSize: 13 }} />}
                      label={t("schedule.liveDeckPrivateChip")}
                      sx={{ height: 18, fontSize: "0.7rem", mb: 0.5, mr: 0.5 }}
                    />
                  )}
                  {m?.scheduleItem && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={t("talkMaterials.attached", { title: m.scheduleItem.title })}
                      sx={{ height: 18, fontSize: "0.7rem", mb: 0.5, maxWidth: "100%" }}
                    />
                  )}
                  <Typography
                    variant="body2"
                    fontWeight={600}
                    sx={{
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      mb: 0.5,
                    }}
                  >
                    {card.title}
                  </Typography>
                  {card.speaker ? (
                    // リンクは重ねリンクの上に出す（プロフィールへ飛べるように）
                    <Box sx={{ position: "relative", zIndex: 2, display: "inline-flex" }}>
                      <UserLink
                        username={card.speaker.username}
                        name={card.speaker.name}
                        avatarUrl={card.speaker.avatarUrl}
                        withAvatar
                        avatarSize={20}
                        sx={{ fontSize: "0.8125rem" }}
                      />
                    </Box>
                  ) : card.speakerName ? (
                    <Typography variant="caption" color="text.secondary">
                      {card.speakerName}
                    </Typography>
                  ) : null}
                </Box>
                {/* コマの登壇者本人だけに出す資料 URL の編集（カードのリンク遷移は抑止する） */}
                {isOwnSlot && it && (
                  <IconButton
                    size="small"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditing(it);
                    }}
                    title={t("schedule.materialEdit")}
                    sx={cornerButtonSx}
                  >
                    <EditOutlinedIcon fontSize="small" />
                  </IconButton>
                )}
                {/* 出した本人と運営に出す操作（直す・消す・枠に付ける） */}
                {m && canEditPosted && (
                  <IconButton
                    size="small"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenu({ anchor: e.currentTarget, material: m });
                    }}
                    aria-label={t("talkMaterials.edit")}
                    sx={cornerButtonSx}
                  >
                    <MoreVertIcon fontSize="small" />
                  </IconButton>
                )}
              </Card>
            );
          })}
        </Box>

        <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
          {menu?.material.mine && (
            <MenuItem onClick={() => { setPosting(menu.material); setMenu(null); }}>{t("talkMaterials.edit")}</MenuItem>
          )}
          {menu && canManage && (
            <MenuItem onClick={() => { setAttachMenu({ anchor: menu.anchor, material: menu.material }); setMenu(null); }}>
              {t("talkMaterials.attach")}
            </MenuItem>
          )}
          {menu && (
            <MenuItem
              onClick={() => {
                const target = menu.material;
                setMenu(null);
                if (window.confirm(t("talkMaterials.removeConfirm", { title: target.title }))) remove.mutate(target.id);
              }}
            >
              {t("talkMaterials.remove")}
            </MenuItem>
          )}
        </Menu>
        <Menu open={Boolean(attachMenu)} anchorEl={attachMenu?.anchor} onClose={() => setAttachMenu(null)}>
          {attachMenu?.material.scheduleItem && (
            <MenuItem onClick={() => { attach.mutate({ id: attachMenu.material.id, scheduleItemId: null }); setAttachMenu(null); }}>
              {t("talkMaterials.attachNone")}
            </MenuItem>
          )}
          {attachMenu && attachable.map((it) => (
            <MenuItem
              key={it.id}
              selected={attachMenu.material.scheduleItem?.id === it.id}
              onClick={() => { attach.mutate({ id: attachMenu.material.id, scheduleItemId: it.id }); setAttachMenu(null); }}
            >
              {it.title}
            </MenuItem>
          ))}
        </Menu>

        {editing && (
          <MaterialEditDialog
            eventId={eventId}
            item={editing}
            onClose={() => setEditing(null)}
          />
        )}
        {posting && (
          <TalkMaterialDialog
            eventId={eventId}
            editing={posting === "new" ? null : posting}
            onClose={() => setPosting(null)}
          />
        )}
      </CardContent>
    </Card>
  );
}

const cornerButtonSx = {
  position: "absolute",
  top: 4,
  right: 4,
  zIndex: 2,
  bgcolor: "background.paper",
  "&:hover": { bgcolor: "background.paper" },
} as const;
