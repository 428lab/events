import { Alert, Avatar, Box, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useEvent } from "../api/hooks.js";
import { useMeetRanking } from "../api/eventMeetHooks.js";
import { EventBreadcrumbs } from "../components/EventBreadcrumbs.js";

/**
 * 出会いランキング（運営用）。投影とは別の、スタッフだけが手元で見る画面（オーナー 2026-11-29）。
 *
 * - 全員の順位・名前・アイコン・件数を出す。参加者向けの設定（目隠し・名前なし・オフ）に依らない
 *   （景品配布などの運営用。サーバーの /meets/ranking はスタッフだけに返す）
 * - 出会いが記録されると合図で取り直す（定期の取り直しはしない）
 * - 目隠しの「明かす／隠す」はここには置かない（オーナー決定。名前が見えている手元で押すと、
 *   投影に写したくない順位まで開けやすいので、開くのは投影画面だけ）
 */
export function MeetRankingStaffPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const { data: eventData } = useEvent(id);
  // イベント配下の表示はイベント内の役割だけで判定する（景品デスクと同じ。isAdmin は混ぜない #275）
  const isStaff = eventData?.myRole === "staff";
  const { data } = useMeetRanking(id, isStaff);

  if (eventData && !isStaff) {
    return <Alert severity="warning">{t("staffOps.meetRankingStaffOnly")}</Alert>;
  }
  const event = eventData?.event;
  const rows = data?.ranking ?? [];

  return (
    <Stack spacing={2}>
      {event && (
        <EventBreadcrumbs eventId={id} eventTitle={event.title} current={t("staffOps.meetRankingTitle")} />
      )}
      <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="h5" fontWeight={700} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <HandshakeOutlinedIcon />
          {t("staffOps.meetRankingTitle")}
        </Typography>
        <Button size="small" startIcon={<ArrowBackIcon />} component={RouterLink} to={`/events/${id}`}>
          {t("staffOps.backToEventLink")}
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {t("staffOps.meetRankingNote")}
      </Typography>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        {event && event.meetRanking !== "off" && (
          <Button size="small" variant="outlined" startIcon={<OpenInFullIcon />} component={RouterLink} to={`/events/${id}/meet-ranking/screen`}>
            {t("eventSocial.meetRankingOpenScreen")}
          </Button>
        )}
        {event?.meetPrizes && (
          <Button size="small" variant="outlined" startIcon={<CardGiftcardIcon />} component={RouterLink} to={`/events/${id}/prize-desk`}>
            {t("staffOps.prizeDeskTitle")}
          </Button>
        )}
      </Stack>
      {data && (
        <Card variant="outlined">
          <CardContent>
            {rows.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t("staffOps.meetRankingEmpty")}
              </Typography>
            ) : (
              <Stack spacing={0.75} data-testid="meet-ranking-staff-list">
                {rows.map((r) => (
                  <Stack key={r.userId} direction="row" spacing={1.5} alignItems="center">
                    {/* 同数は同順位（サーバーの RANK()） */}
                    <Typography
                      variant="body2"
                      fontWeight={700}
                      sx={{ width: 32, textAlign: "right", flexShrink: 0, color: r.rank <= 3 ? "secondary.main" : "text.secondary" }}
                    >
                      {r.rank}
                    </Typography>
                    <Avatar src={r.avatarUrl ?? undefined} sx={{ width: 32, height: 32, fontSize: 15 }}>
                      {r.name.charAt(0)}
                    </Avatar>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap>
                        {r.name}
                      </Typography>
                    </Box>
                    <Typography variant="body2" fontWeight={700} sx={{ flexShrink: 0 }}>
                      {t("eventSocial.meetRankingCount", { n: r.count })}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
