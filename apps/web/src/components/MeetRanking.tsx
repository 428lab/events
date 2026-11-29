import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Stack,
  Typography,
} from "@mui/material";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { MEET_RANKING_PANEL_TOP, type MeetRankingLive } from "@eventer/shared";
import { useMeetRankingLive } from "../api/eventMeetHooks.js";

/**
 * 出会いランキング (#418)。
 *
 * - `MeetRankingBoard` … 投影ページ用の描画。会場で読める大きさ・ダーク固定
 *   （配信画面と同じ夜空系。周囲の投影と並べても浮かない）
 * - `MeetRankingPanel` … イベント詳細ページの小さなカード。投影ページへの入口を兼ねる
 *
 * どちらもデータは同じ live API（定期取得はせず、投影ページは合図 `meet-ranking` で取り直す）。オフのイベント・非メンバーには
 * サーバーが 404 を返すので、ここでの出し分けは利便のためで防御ではない。
 */

/** 投影のダーク配色（LiveScreenPage・デフォルト配信セットと同系） */
export const BOARD_BG = "#0E1426";
export const BOARD_TEXT = "#EAF0F7";
export const BOARD_SUB = "#97A3BC";
export const BOARD_ACCENT = "#2DD4BF";
/** 1〜3位のメダル色 */
const MEDAL = ["#FFD54F", "#CFD8DC", "#D8A47F"] as const;

/** 行の基準の高さ（scale 1）。1〜3位は大きく出す */
const ROW_H_TOP = 96;
const ROW_H = 64;
/** この幅（scale 1 の設計幅）より狭い画面では、行全体を幅に合わせて縮める。
 *  スマホ（約 340px）で名前が「紗…」まで見切れ、順位の列が左に余白を作っていたため */
const BOARD_DESIGN_WIDTH = 480;
const MIN_FIT = 0.6;

function rankColor(rank: number): string {
  return rank <= 3 ? MEDAL[rank - 1] : BOARD_SUB;
}

interface BoardRow {
  /** 行の同一性（named は userId / anonymous は件数）。top の遷移はこれが保つ */
  key: string;
  rank: number;
  /** named の名前部。anonymous は「N人と出会った」の文 */
  label: string;
  avatarUrl?: string | null;
  /** 右端の値（named は件数 / anonymous は同数の人数。1人なら空） */
  value: string;
  /** value が変わった瞬間のパルス起動用（key の差し替えでアニメが再生される） */
  valueKey: string;
  /** 目隠しモードで、まだ明かしていない行（名前・アバターを持たない） */
  hidden?: boolean;
  /** 目隠しモードで明かされた行（明かした瞬間の動きに使う） */
  revealed?: boolean;
}

function toBoardRows(data: MeetRankingLive, t: TFunction): BoardRow[] {
  if (data.mode === "blind") {
    // 目隠し: 明かしていない行は「？？？」。行の同一性は順位と並び（名前を持たないため）
    return data.ranking.map((r, i) =>
      r.revealed
        ? {
            key: r.userId,
            rank: r.rank,
            label: r.name,
            avatarUrl: r.avatarUrl,
            value: t("eventSocial.meetRankingCount", { n: r.count }),
            valueKey: `n-${r.count}`,
            revealed: true,
          }
        : {
            key: `h-${i}`,
            rank: r.rank,
            label: t("eventSocial.meetRankingHiddenName"),
            avatarUrl: null,
            value: t("eventSocial.meetRankingCount", { n: r.count }),
            valueKey: `n-${r.count}`,
            hidden: true,
          },
    );
  }
  if (data.mode === "named") {
    return data.ranking.map((r) => ({
      key: r.userId,
      rank: r.rank,
      label: r.name,
      avatarUrl: r.avatarUrl,
      value: t("eventSocial.meetRankingCount", { n: r.count }),
      valueKey: `n-${r.count}`,
    }));
  }
  return data.ranking.map((r) => ({
    key: `c-${r.count}`,
    rank: r.rank,
    label: t("eventSocial.meetRankingAnonRow", { n: r.count }),
    value:
      r.people > 1 ? t("eventSocial.meetRankingAnonPeople", { n: r.people }) : "",
    valueKey: `p-${r.people}`,
  }));
}

/**
 * 投影用の一覧。行を絶対配置し、順位変動は top の CSS transition で
 * 「するっと」入れ替える（FLIP相当・CSSのみ。ライブラリは使わない）。
 */
export function MeetRankingBoard({
  data,
  scale: userScale,
  onToggle,
  opening,
}: {
  data: MeetRankingLive;
  scale: number;
  /** 押して名前を待っている順位。押した瞬間からめくる動きを出す（応答を待つ間も押せたと分かる） */
  opening?: ReadonlySet<number>;
  /** 運営だけ（目隠しモード）: 行を押すたびにその順位を 明かす（hidden=true のとき）／隠す を切り替える。
   * 明かすと全員に見える。無ければ押せない */
  onToggle?: (rank: number, hidden: boolean | undefined) => void;
}) {
  const { t } = useTranslation();
  const rows = toBoardRows(data, t);
  const empty = rows.length === 0;
  // 幅に合わせた縮小率（文字サイズ A-/A+ の scale に掛ける）。測る前は 1
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
    // 空表示と一覧で測る要素が入れ替わるので、そのときに付け直す
  }, [empty]);
  const fit = width > 0 ? Math.max(MIN_FIT, Math.min(1, width / BOARD_DESIGN_WIDTH)) : 1;
  const scale = userScale * fit;

  let offset = 0;
  const positioned = rows.map((r) => {
    const top3 = r.rank <= 3;
    const height = (top3 ? ROW_H_TOP : ROW_H) * scale;
    const top = offset;
    offset += height;
    return { ...r, top3, height, top };
  });

  if (positioned.length === 0) {
    return (
      <Box ref={frame}>
        <Typography sx={{ fontSize: 28 * scale, color: BOARD_SUB, textAlign: "center", py: 4 }}>
          {t("eventSocial.meetRankingEmpty")}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      ref={frame}
      sx={{
        position: "relative",
        height: offset,
        "@keyframes meetCountPulse": {
          "0%": { transform: "scale(1.35)", opacity: 0.4 },
          "100%": { transform: "scale(1)", opacity: 1 },
        },
        "@keyframes meetRowIn": {
          from: { opacity: 0 },
          to: { opacity: 1 },
        },
        // 明かした瞬間: 行がカードのようにくるっとめくれて名前が出る（オーナー 2026-11-27
        // 「ポチッと押すとめくれるように」）。動きを減らす設定では動かさずに切り替える
        // 押してから名前が届くまで: 行が半分めくれかけて揺れる（ガイドは出さず、行そのものが動く）
        "@keyframes meetOpening": {
          "0%": { transform: "perspective(600px) rotateX(0deg)" },
          "50%": { transform: "perspective(600px) rotateX(-55deg)", opacity: 0.6 },
          "100%": { transform: "perspective(600px) rotateX(0deg)" },
        },
        "@keyframes meetReveal": {
          "0%": { opacity: 0, transform: "perspective(600px) rotateX(-90deg)" },
          "60%": { opacity: 1, transform: "perspective(600px) rotateX(12deg)" },
          "100%": { opacity: 1, transform: "none" },
        },
        "@media (prefers-reduced-motion: reduce)": {
          "& *": { animation: "none !important", transition: "none !important" },
        },
      }}
    >
      {positioned.map((r) => (
        <Box
          key={r.key}
          // 目隠しモードでは、運営は行を押すたびに 明かす／隠す を切り替える（キーボードは Enter / Space）。
          // 投影に写るので、ヒントや押せる見た目（ホバーの色・枠）は出さない（オーナー 2026-11-27）
          {...(onToggle && r.rank > 0
            ? {
                role: "button",
                tabIndex: 0,
                "aria-pressed": !r.hidden,
                "aria-busy": Boolean(r.hidden && opening?.has(r.rank)),
                "aria-label": t(r.hidden ? "eventSocial.meetRankingRevealRank" : "eventSocial.meetRankingHideRank", { rank: r.rank }),
                onClick: () => onToggle(r.rank, r.hidden),
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onToggle(r.rank, r.hidden);
                  }
                },
              }
            : {})}
          sx={{
            ...(onToggle ? { cursor: "inherit", outline: "none" } : {}),
            position: "absolute",
            left: 0,
            right: 0,
            top: r.top,
            height: r.height,
            display: "flex",
            alignItems: "center",
            gap: `${16 * scale}px`,
            px: 1,
            // 順位変動はこの transition が受け持つ
            transition: "top 500ms ease",
            // 圏外→圏内の行はフェードイン。明かされた行は、めくれる動きにする（key が名前の行に替わって1回だけ再生される）
            animation: r.revealed
              ? "meetReveal 700ms ease"
              : r.hidden && opening?.has(r.rank)
                ? "meetOpening 900ms ease-in-out infinite"
                : "meetRowIn 400ms ease",
            transformOrigin: "center",
          }}
        >
          <Typography
            component="span"
            sx={{
              width: 64 * scale,
              textAlign: "right",
              fontSize: (r.top3 ? 44 : 28) * scale,
              fontWeight: 800,
              color: rankColor(r.rank),
              flexShrink: 0,
            }}
          >
            {r.rank}
          </Typography>
          {r.avatarUrl !== undefined && (
            <Avatar
              src={r.avatarUrl ?? undefined}
              sx={{
                width: (r.top3 ? 64 : 44) * scale,
                height: (r.top3 ? 64 : 44) * scale,
                fontSize: (r.top3 ? 30 : 20) * scale,
                ...(r.hidden ? { bgcolor: "rgba(151,163,188,0.25)", color: BOARD_SUB } : {}),
              }}
            >
              {r.hidden ? "?" : r.label.charAt(0)}
            </Avatar>
          )}
          <Typography
            component="span"
            noWrap
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: (r.top3 ? 40 : 26) * scale,
              fontWeight: r.top3 ? 800 : 600,
              color: r.hidden ? BOARD_SUB : BOARD_TEXT,
              letterSpacing: r.hidden ? "0.2em" : undefined,
            }}
          >
            {r.label}
          </Typography>
          {r.value && (
            <Typography
              component="span"
              key={r.valueKey}
              sx={{
                fontSize: (r.top3 ? 44 : 28) * scale,
                fontWeight: 800,
                color: BOARD_ACCENT,
                flexShrink: 0,
                animation: "meetCountPulse 700ms ease",
              }}
            >
              {r.value}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}

/**
 * イベント詳細ページの小さなランキングカード。上位3位ぶんと自分の順位だけ出し、
 * 全体は投影ページへ誘導する。設定がオンのイベントの確定メンバーにだけ描画される
 * （出し分けは呼び出し側 EventDetailPage）。
 */
export function MeetRankingPanel({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { data } = useMeetRankingLive(eventId, true);
  if (!data) return null;

  // 投影は全員を出すが、詳細の小カードは上位だけ（全体は投影ページへ）
  const rows = toBoardRows(data, t).filter((r) => r.rank <= MEET_RANKING_PANEL_TOP);

  return (
    <Card variant="outlined">
      <CardContent>
        <Typography
          variant="h6"
          gutterBottom
          sx={{ display: "flex", alignItems: "center", gap: 0.75 }}
        >
          <HandshakeOutlinedIcon fontSize="small" />
          {t("eventSocial.meetRankingHeading")}
        </Typography>
        {/* 主催者が書いた説明（任意）。小カードでは1行の添え書きにする */}
        {data.note && (
          <Typography
            variant="body2"
            color="secondary.main"
            fontWeight={600}
            sx={{ mb: 1, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
          >
            {data.note}
          </Typography>
        )}
        {rows.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t("eventSocial.meetRankingEmpty")}
          </Typography>
        ) : (
          <Stack spacing={0.75}>
            {rows.map((r) => (
              <Stack key={r.key} direction="row" spacing={1.5} alignItems="center">
                <Typography
                  variant="body2"
                  fontWeight={700}
                  sx={{ width: 24, textAlign: "right", color: "secondary.main" }}
                >
                  {r.rank}
                </Typography>
                {r.avatarUrl !== undefined && (
                  <Avatar
                    src={r.avatarUrl ?? undefined}
                    sx={{ width: 28, height: 28, fontSize: 14 }}
                  >
                    {r.hidden ? "?" : r.label.charAt(0)}
                  </Avatar>
                )}
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} color={r.hidden ? "text.secondary" : undefined} noWrap>
                  {r.label}
                </Typography>
                {r.value && (
                  <Typography variant="body2" fontWeight={700}>
                    {r.value}
                  </Typography>
                )}
              </Stack>
            ))}
          </Stack>
        )}
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mt: 1.5 }}
        >
          <Typography variant="caption" color="text.secondary">
            {data.me
              ? t("eventSocial.meetRankingMe", {
                  rank: data.me.rank,
                  count: data.me.count,
                })
              : t("eventSocial.meetRankingTotal", { n: data.totalRanked })}
          </Typography>
          <Button
            component={RouterLink}
            to={`/events/${eventId}/meet-ranking/screen`}
            size="small"
            startIcon={<OpenInFullIcon />}
          >
            {t("eventSocial.meetRankingOpenScreen")}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
