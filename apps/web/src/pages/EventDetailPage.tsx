import { Suspense, lazy, useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import EggIcon from "@mui/icons-material/Egg";
import HourglassBottomIcon from "@mui/icons-material/HourglassBottom";
import LockIcon from "@mui/icons-material/Lock";
import { Link as RouterLink, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { meetProgress } from "@eventer/shared";
import { Markdown } from "../components/Markdown.js";
import { SchedulePanel } from "../components/SchedulePanel.js";
import { ShareButton } from "../components/ShareButton.js";
import { EntranceQrButton } from "../components/EntranceQrButton.js";
import { AddToCalendarButton } from "../components/AddToCalendarButton.js";
import { eventImageUrl, useEvent, useEventMembers, useMe, type EventCommunityRef } from "../api/hooks.js";
import { useMyMeetPartners } from "../api/eventMeetHooks.js";
import { useEventChatAccess } from "../lib/useEventChatAccess.js";
import { useContestAnchor } from "../lib/useContestAnchor.js";
import { useEventTiming } from "../lib/useEventTiming.js";
import { EventPhotos } from "../components/EventPhotos.js";
import { EventComments } from "../components/EventComments.js";
import { EventSchedule } from "../components/EventSchedule.js";
import { EventMaterials } from "../components/EventMaterials.js";
import { EventFeedback } from "../components/EventFeedback.js";
import { EventQa } from "../components/EventQa.js";
import { MeetRankingPanel } from "../components/MeetRanking.js";
import { MeetQrButton } from "../components/MeetQrButton.js";
import { MeetPrizePanel } from "../components/MeetPrizes.js";
import { BingoPanel } from "../components/BingoCard.js";
import { useBingoState } from "../api/bingoHooks.js";
import { useRecordView } from "../api/analyticsHooks.js";
import { OfferVenueButton } from "../components/VenueOffers.js";
import { EventActionButtons } from "../components/EventActionButtons.js";
import { EventAwards } from "../components/EventAwards.js";
import { WarikanSummaryCard } from "../components/WarikanSummaryCard.js";
import { useWarikan } from "../api/warikanHooks.js";
import { EventJoinPanel } from "../components/EventJoinPanel.js";
import { EventMemberList, type MeetFilter } from "../components/EventMemberList.js";
import { EventDetailSidebar } from "../components/EventDetailSidebar.js";
import { EventSubmissions } from "../components/EventSubmissions.js";
import { PresentedDecks } from "../components/PresentedDecks.js";
import { TeamPicker } from "../components/TeamPicker.js";
import { EventInquiryButton } from "../components/EventInquiryButton.js";
import { EventStaffActions, ScheduledPublishNotice } from "../components/EventStaffActions.js";
import {
  formatDateRange,
  formatDateTime,
  participantCountLabel,
  roleLabel,
  venueLabel,
} from "../lib/format.js";

/** 参加者一覧の出会いの絞り込み `?meets=` (#733)。知らない値は「すべて」 */
const MEET_FILTERS: readonly MeetFilter[] = ["all", "met", "unmet"];
function parseMeetFilter(value: string | null): MeetFilter {
  return MEET_FILTERS.find((f) => f === value) ?? "all";
}

/** 到着後、上のカードが遅れて伸びても位置を追従する時間（ミリ秒） */
const PARTICIPANTS_FOLLOW_MS = 3000;

/** `#participants` へのスクロール (#733)。一覧のデータが揃ってから飛び、上のコンテンツ
 * （画像・タイムテーブル等）が後から伸びても、到着後しばらくは ResizeObserver で位置を合わせ直す。
 * 利用者が自分でスクロールし始めたら追従をやめる */
function useParticipantsAnchor(ready: boolean) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!ready || hash !== "#participants") return;
    const target = document.getElementById("participants");
    if (!target) return;
    const scroll = () => target.scrollIntoView?.({ block: "start" });
    scroll();
    target.focus({ preventScroll: true });
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(scroll);
    observer.observe(document.body);
    const stop = () => {
      observer.disconnect();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    const timer = setTimeout(stop, PARTICIPANTS_FOLLOW_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [hash, key, ready]);
}

/** Nostrチャット (#199)。nostr-tools（暗号ライブラリ）が大きいため遅延読み込みで分離する */
const EventChat = lazy(() =>
  import("../components/EventChat.js").then((m) => ({ default: m.EventChat })),
);

export function EventDetailPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const { data: me } = useMe();
  const { data, isLoading, isError } = useEvent(id);
  // 参加確定メンバーか（コメント・チャット・Q&A の条件）と、チャットが実際に
  // 使えるか。同じ式を専用ページ側と2か所に持たないため hook に寄せてある (#215)
  const { canChat, chatAvailable } = useEventChatAccess(id);
  // 表示位置と内容は同じ状態を見る。位置変更でポーリングを作り直さない (#500)。
  const { data: bingo } = useBingoState(id, canChat);
  // 割り勘 (#556)。イベント設定でオン (#635) かつログイン中なら帳簿を取りに行き、200 なら導線を出す
  // （取消した当事者も含む。myRole は canceled の人に入らないので GET の結果で判定する）。
  // 404 は帳簿を見られない人で、何も出さない。オフのイベントでは GET 自体を叩かない
  const warikan = useWarikan(id, Boolean(me) && Boolean(data?.event.warikanEnabled));
  // 終了・締切の判定と1分ごとの時計。ページで1回だけ呼んで子に配る
  const timing = useEventTiming(data?.event);
  // 公開イベントの表示を記録（サーバー側で下書き・主催者/管理者は除外）
  useRecordView(id, data?.event.status === "published");

  useContestAnchor("contest-operations", Boolean(data));

  // 出会った人・まだの人 (#733)。確定メンバー本人に、開始30分前から（終了後も）出す。
  // 「まだ」の絞り込みと上部の1行は、記録できる時間帯（終了2時間後まで）だけ
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { data: members } = useEventMembers(id, true);
  const meetPartnersEnabled = canChat && timing.meetProgressVisible;
  const meetPartners = useMyMeetPartners(id, meetPartnersEnabled);
  const meetPartnerIds = meetPartnersEnabled && meetPartners.data ? new Set(meetPartners.data.userIds) : null;
  const requestedMeetFilter = parseMeetFilter(searchParams.get("meets"));
  // 期間外・権限外で指定された「まだ」は、黙って「すべて」にする
  const meetFilter: MeetFilter = requestedMeetFilter === "unmet" && !timing.meetWindowOpen ? "all" : requestedMeetFilter;
  // 絞り込みの切り替えでも `#participants` を残す。プロフィール等から戻ったとき一覧の位置へ戻れるように
  const setMeetFilter = (filter: MeetFilter) => {
    const next = new URLSearchParams(searchParams);
    next.set("meets", filter);
    navigate({ pathname: location.pathname, search: `?${next.toString()}`, hash: "#participants" }, { replace: true });
  };
  const showUnmetInParticipants = () => setMeetFilter("unmet");
  useParticipantsAnchor(Boolean(data) && Boolean(members) && (!meetPartnersEnabled || meetPartners.isFetched));

  if (isError) {
    return <Alert severity="info">{t("eventDetail.notFound")}</Alert>;
  }
  if (isLoading || !data)
    return <Typography>{t("common.loading")}</Typography>;
  const { event, myRole, membersNote } = data;
  const community = data.community;
  const fromRequests = data.fromRequests ?? [];
  const cohosts = data.cohosts ?? [];

  const isMember = Boolean(myRole);
  // アプリ管理者でも、このページでは自分のロールどおりに表示する
  // （他人のイベントでは一般参加者と同じ見え方にする）
  const isStaff = myRole === "staff";
  const contest = event.contestMode;
  const deadline = event.registrationDeadline;
  // 住所はオフライン・ハイブリッドのときだけ出す（オンラインに変えても列は残るため）
  const venueAddress =
    event.venueType !== "online" ? event.venueAddress?.trim() || null : null;
  const bingoPanel = canChat
    ? <BingoPanel showManagementActions={false} eventId={id} myRole={myRole} data={bingo} />
    : null;

  return (
    // 本文の列は残りの幅を使い、右列（参加者）は読める幅で止める。器が広い PC で右列だけ
    // 太らないように（オーナー指摘 2026-11-22）。md 未満は1列で、これまでと同じ
    <Box
      sx={{
        display: "grid",
        gap: 3,
        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 2fr) minmax(280px, 1fr)", lg: "minmax(0, 1fr) 400px" },
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Stack spacing={3}>
      {/* 下書きの注意 (#613)。公開・予約取り消しのボタンは見出し直下の主ボタンが持つ。
          予約公開 (#624) があるときは運営ページと同じく公開予定の案内（「予約を取り消す」付き）に替える */}
      {isStaff && event.status === "draft" && !event.publishAt && (
        <Alert severity="warning"><Trans i18nKey="eventDetail.draftNotice" components={{ b: <strong /> }} /></Alert>
      )}
      {isStaff && event.status === "draft" && event.publishAt && (
        <ScheduledPublishNotice event={event} date={formatDateTime(event.publishAt)} />
      )}
      {eventImageUrl(event) && (
        <Box
          component="img"
          src={eventImageUrl(event)!}
          alt={event.title}
          sx={{
            width: "100%",
            aspectRatio: "1200 / 630",
            objectFit: "cover",
            borderRadius: 2,
          }}
        />
      )}

      <Box>
        {(community || cohosts.length > 0) && (
          // 主催・共催は1つの flex 行に並べ、縦の中心をそろえる（inline 同士のベースライン揃えだと
          // 「共催」の小さい文字を含む共催側だけ下にずれる #640）。狭い幅では折り返す
          <Box
            data-testid="event-community-refs"
            sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, mb: 0.5 }}
          >
            {community && <CommunityRefLink community={community} />}
            {/* 共催コミュニティ (#625)。主催の後ろに承認順で、同じ見た目に「共催」を添えて並べる */}
            {cohosts.map((cohost) => (
              <CommunityRefLink key={cohost.id} community={cohost} cohost />
            ))}
          </Box>
        )}
        {/* 生まれ元のたまご（あったらいいな）への逆リンク */}
        {fromRequests.map((r) => (
          <Box
            key={r.id}
            component={RouterLink}
            to={`/requests/${r.id}`}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              mb: 0.5,
              color: "text.secondary",
              textDecoration: "none",
              "&:hover": { textDecoration: "underline" },
            }}
          >
            <Typography
              variant="body2"
              sx={{ display: "flex", alignItems: "center", gap: 0.5 }}
            >
              <EggIcon fontSize="inherit" />
              {t("eventDetail.fromRequest", { title: r.title })}
            </Typography>
          </Box>
        ))}
        <Typography variant="h5" fontWeight={700}>
          {event.title}
        </Typography>
        {event.subtitle && (
          <Typography variant="subtitle1" color="text.secondary" sx={{ mt: 0.5 }}>
            {event.subtitle}
          </Typography>
        )}
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          flexWrap="wrap"
          useFlexGap
          sx={{ mt: 1 }}
        >
          {event.status !== "published" && (
            <Chip
              size="small"
              color="warning"
              label={
                // 予約公開 (D-EVENT-SCHEDULED-PUBLISH)：下書きでも公開の予定があれば日時を出す
                event.status === "draft" && event.publishAt
                  ? t("eventDetail.scheduledChip", { date: formatDateTime(event.publishAt) })
                  : event.status
              }
            />
          )}
          {event.visibility !== "public" && (
            <Chip size="small" label={t(`eventAccess.${event.visibility}`)} />
          )}
          {myRole && <Chip size="small" label={roleLabel(myRole)} />}
          <ShareButton slug={event.slug} title={event.title} />
          {/* 入場QRはファーストビューに出す（受付でスクロールして探させない）。条件は EntranceQrButton */}
          <EntranceQrButton eventId={id} event={event} ended={timing.ended} variant="contained" />
          {/* 出会いのQRもファーストビューから開く。確定メンバーで、記録できる時間帯だけ */}
          <MeetQrButton show={canChat && timing.meetWindowOpen} />
          {/* 出会った人数と「まだの人を見る」(#733)。出会いQRと同じ条件（確定メンバー・記録できる時間帯） */}
          {canChat && timing.meetWindowOpen && meetPartnerIds && members && (
            <MeetProgressLine
              {...meetProgress(members, meetPartnerIds, me?.id)}
              onShowUnmet={showUnmetInParticipants}
            />
          )}
          {/* 運営の入口 (#613)。出す条件と中身は EventStaffActions が全部持つ */}
          <EventStaffActions eventId={id} event={event} myRole={myRole} canManageSchedule={Boolean(data.canManageSchedule)}
            canManageAccess={Boolean(data.canManageAccess)} chatAvailable={chatAvailable} timing={timing}
            sx={{ ml: { md: "auto" }, width: { xs: "100%", md: "auto" } }} />
        </Stack>
        <Typography
          variant="h6"
          fontWeight={700}
          sx={{
            mt: 1,
            color: event.scheduling
              ? (theme) =>
                  theme.palette.mode === "light"
                    ? theme.palette.warning.dark
                    : theme.palette.warning.main
              : "primary.main",
            display: "flex",
            alignItems: "center",
            gap: 0.75,
          }}
        >
          <CalendarMonthIcon fontSize="small" />
          {event.scheduling
            ? t("eventDetail.schedulingTbd")
            : formatDateRange(event.startsAt, event.endsAt)}
        </Typography>
        {/* Google カレンダーに追加 (#487)。出す条件はボタン側が全部持つ */}
        <AddToCalendarButton event={event} />
        {/* 募集締切 (#269)。設定されているときだけ出す（未設定は従来の見た目のまま） */}
        {deadline !== null && (
          <Typography
            variant="body2"
            sx={{
              mt: 0.5,
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              // 締切間近は目に留まるように強調。締切後は落ち着いた色に戻す
              color: timing.registrationClosed
                ? "text.secondary"
                : timing.deadlineRemaining
                  ? (theme) =>
                      theme.palette.mode === "light"
                        ? theme.palette.warning.dark
                        : theme.palette.warning.main
                  : "text.secondary",
              fontWeight: timing.deadlineRemaining ? 700 : 400,
            }}
          >
            <HourglassBottomIcon fontSize="small" />
            {t("eventDetail.deadlineAt", { date: formatDateTime(deadline) })}
            {timing.registrationClosed
              ? t("eventDetail.deadlineClosedSuffix")
              : timing.deadlineRemaining
                ? t("eventDetail.deadlineRemainingSuffix", {
                    remaining: timing.deadlineRemaining,
                  })
                : ""}
          </Typography>
        )}
        <Typography color="text.secondary" sx={{ mt: 0.5 }}>
          {/* 区切りの記号は言語で変わるので辞書が持つ (#363) */}
          {venueLabel(event.venueType)}
          {t("common.dotSeparator")}
          {participantCountLabel(event)}
        </Typography>
      </Box>

      {/* 割り勘 (#556)。自分の行のうち「済み」でないものがあるときだけ出る（出し分けはカード側）。
          督促の通知を作らないので、気づける場所として見出しの直後に置く。
          取消した当事者にも出すため、canChat に限らずログイン中なら帳簿を取りに行く（404 は無表示）。
          イベント設定でオフ (#635) なら出さず、帳簿も取りに行かない */}
      {event.warikanEnabled && me && <WarikanSummaryCard eventId={id} />}

      {/* 調整中は常に表示。確定後は候補があり表示オンなら結果を表示（パネル側で判定） */}
      <SchedulePanel
        showManagementActions={false}
        eventId={event.id}
        isStaff={isStaff}
        anonymous={event.scheduleAnonymous}
        finalized={!event.scheduling}
        visible={event.scheduleVisible}
        eventStartsAt={event.startsAt}
        eventEndsAt={event.endsAt}
      />

      {/* 表彰の結果と、詳細な結果ページへの導線（出し分けはパネル側） */}
      <EventAwards eventId={id} contest={contest} ended={timing.ended} />

      {(event.description || venueAddress) && (
        <Card variant="outlined">
          <CardContent>
            {/* 説明は長い文章なので、器が広くても1行が長くなりすぎないよう読める幅で止める */}
            {event.description && <Box sx={{ maxWidth: "75ch" }}><Markdown>{event.description}</Markdown></Box>}
            {event.venueOffline && (
              <Typography variant="body2" sx={{ mt: 2 }}>
                {t("eventDetail.venueOffline", { venue: event.venueOffline })}
              </Typography>
            )}
            {/* 住所と地図。会場ページ (VenueDetailPage) と同じキー不要の埋め込み＋公式リンク */}
            {venueAddress && (
              <Box sx={{ mt: event.venueOffline ? 0.5 : 2 }}>
                <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                  {t("eventDetail.venueAddress", { address: venueAddress })}
                </Typography>
                <Box
                  component="iframe"
                  title={t("eventDetail.venueMapTitle")}
                  src={`https://maps.google.com/maps?q=${encodeURIComponent(venueAddress)}&z=16&output=embed`}
                  referrerPolicy="no-referrer"
                  sx={{
                    width: "100%",
                    height: 300,
                    border: 0,
                    borderRadius: 2,
                    display: "block",
                    mt: 1,
                  }}
                />
                <Link
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueAddress)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="body2"
                  sx={{ display: "inline-block", mt: 0.5 }}
                >
                  {t("eventDetail.venueMapOpen")}
                </Link>
              </Box>
            )}
            {event.venueOnline && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                {t("eventDetail.venueOnline")}{" "}
                <Link href={event.venueOnline} target="_blank" rel="noreferrer">
                  {event.venueOnline}
                </Link>
              </Typography>
            )}
          </CardContent>
        </Card>
      )}

      {/* 受付中・抽選中は入口を優先する。終了後はタイムテーブルの下へ (#500)。 */}
      {bingo?.status !== "ended" && bingoPanel}

      {/* タイムテーブル（閲覧はイベントが見える人全員、編集は staff） */}
      <EventSchedule
        showManagementActions={false}
        eventId={id}
        eventStartsAt={event.scheduling ? null : event.startsAt}
        isStaff={isStaff}
      />

      {/* 発表資料（docs/talk-materials.md）。タイムテーブルのすぐ下に置く（オーナー 2026-11-29
          「登壇資料がどこにあるか見つけられなかった」）。コマの資料・コマに紐付けたスライド・参加者が
          出した資料を1つにまとめる。資料が無くても、出せる人には「発表資料を出す」と一緒に出る */}
      <EventMaterials showManagementActions={false} eventId={id} />

      {bingo?.status === "ended" && bingoPanel}

      {/* いいねフィードバック (#155)。参加確定メンバー＋開始後のみ表示 */}
      <EventFeedback
        eventId={id}
        event={event}
        community={community}
        canLike={canChat}
      />

      {/* 参加者チャット (#199)。確定メンバー＋公開＋日程確定のみ。本文はNostrリレー直通 */}
      {chatAvailable && (
        <Suspense fallback={null}>
          <EventChat
            showManagementActions={false}
            eventId={id}
            event={event}
            myRole={myRole}
          />
        </Suspense>
      )}

      {/* Q&A (#216)。確定メンバーのみ。表示は QaQuestionList に切り出してあり
          投影用画面・プレゼンターのサイドパネル (#215) から再利用する */}
      {canChat && event.qaEnabled && (
        <EventQa showManagementActions={false} eventId={id} canPost={canChat} />
      )}

      {/* 出会いランキング (#418)。設定がオンのイベントの確定メンバーのみ。
          この出し分けは利便のためで、防御はサーバー側の 404（存在ごと隠す）が担う */}
      {canChat && event.meetRanking !== "off" && (
        <MeetRankingPanel eventId={id} />
      )}

      {/* 出会いの景品 (#431)。設定がオンなら誰でも見える（参加の動機）。
          達成・交換済みの本人分はサーバーが確定メンバーにだけ添える */}
      {event.meetPrizes && <MeetPrizePanel eventId={id} />}

      {/* 参加者限定のお知らせ（サーバーが閲覧可の人にだけ返す） */}
      {membersNote && (
        <Card variant="outlined" sx={{ borderColor: "warning.main" }}>
          <CardContent>
            <Typography
              variant="h6"
              sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 1 }}
            >
              <LockIcon
              fontSize="small"
              sx={{
                color: (theme) =>
                  theme.palette.mode === "light"
                    ? theme.palette.warning.dark
                    : theme.palette.warning.main,
              }}
            />
              {t("eventDetail.membersNoteHeading")}
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: "block", mb: 1 }}
            >
              {t("eventDetail.membersNoteCaption")}
            </Typography>
            <Markdown>{membersNote}</Markdown>
          </CardContent>
        </Card>
      )}

      {/* 参加・取消と、そのまわり（入場QR・事前アンケート・参加枠） */}
      <EventJoinPanel
        eventId={id}
        myRole={myRole}
        contest={contest}
        timing={timing}
      />

      {/* イベント配下の各画面への導線（参加者本人にだけ出す） */}
      <EventActionButtons
        eventId={id}
        isMember={isMember}
        showWarikan={event.warikanEnabled && (canChat || warikan.isSuccess)}
        isStaff={isStaff}
        contest={contest}
        attendanceCheck={event.attendanceCheck}
      />

      {/* 主催者への問い合わせ (D-EVENT-CONTACT)。見られる人なら参加前でも送れる */}
      {event.status === "published" && <EventInquiryButton eventId={id} isStaff={isStaff} />}

      {/* 会場オーナー本人の提供オファー。運営の確認操作は管理ページへ。 */}
      {me && !isStaff && event.venueWanted && event.status === "published" && (
        <Box>
          <OfferVenueButton eventId={id} />
        </Box>
      )}

      {/* イベントフォト（参加者は常に、公開設定時は誰でも閲覧） */}
      <EventPhotos
        showManagementActions={false}
        eventId={id}
        myRole={myRole}
        photosPublic={event.photosPublic}
        published={event.status === "published"}
      />

      {/* コメント（閲覧はイベントが見える人全員、投稿は参加確定者のみ） */}
      <EventComments showManagementActions={false} eventId={id} myRole={myRole} canComment={canChat} />

      {/* チーム参加のコンテスト (#9)。参加者が好きなチームを選ぶ */}
      <TeamPicker eventId={id} event={event} myRole={myRole} />

      {/* コンテストの提出物（自分のぶんの編集と、みんなの一覧） */}
      <EventSubmissions eventId={id} event={event} contest={contest} myRole={myRole} />

      {/* 発表が終わったら、発表スライドを並べる（運営には先に「運営だけ」で出る） */}
      <PresentedDecks eventId={id} contest={contest} />
        </Stack>
      </Box>

      {/* 右列は伸ばしたまま（sticky の右列が本文の高さ分だけ動ける） */}
      <Box sx={{ minWidth: 0 }}>
        <EventDetailSidebar>
          {/* 入口（読み取り結果画面・上部の1行）から #participants で飛んでくる (#733)。
              #members は運営ページで使っているので別の名前にする */}
          <Box id="participants" tabIndex={-1} sx={{ scrollMarginTop: 88, outline: "none" }}>
            <EventMemberList
              showManagementActions={false}
              eventId={id}
              isStaff={isStaff}
              attendanceCheck={event.attendanceCheck}
              meetPartnerIds={meetPartnerIds}
              meetFilter={meetFilter}
              onMeetFilterChange={setMeetFilter}
              meetUnmetAvailable={timing.meetWindowOpen}
              selfUserId={me?.id}
            />
          </Box>
        </EventDetailSidebar>
      </Box>
    </Box>
  );
}

/** イベント画面上部の「N人中M人と出会った ・まだの人を見る」の1行 (#733) */
function MeetProgressLine({
  total,
  met,
  onShowUnmet,
}: {
  total: number;
  met: number;
  onShowUnmet: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", columnGap: 0.5 }}>
      <Typography variant="body2" color="text.secondary">
        {t("eventDetail.meetProgress", { n: total, m: met })}
        {t("common.dotSeparator")}
      </Typography>
      <Button size="small" variant="text" onClick={onShowUnmet} sx={{ minWidth: 0, px: 0.5 }}>
        {t("eventDetail.meetSeeUnmet")}
      </Button>
    </Box>
  );
}

/** 見出しの上に出す主催・共催コミュニティへのリンク（アイコン＋名前）。
 * 共催 (#625) は同じ見た目に「共催」を小さく添える。並べる行と間隔は呼び出し側の flex 行が持つ */
function CommunityRefLink({
  community,
  cohost = false,
}: {
  community: EventCommunityRef;
  cohost?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Box
      component={RouterLink}
      to={`/c/${community.slug}`}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        color: "text.secondary",
        textDecoration: "none",
        "&:hover": { textDecoration: "underline" },
      }}
    >
      <Avatar
        src={community.iconUrl ?? undefined}
        variant="rounded"
        sx={{ width: 20, height: 20, fontSize: 12, borderRadius: "5px" }}
      >
        {community.name.charAt(0)}
      </Avatar>
      <Typography variant="body2">{community.name}</Typography>
      {cohost && (
        <Typography variant="caption" color="text.secondary">
          {t("cohost.label")}
        </Typography>
      )}
    </Box>
  );
}
