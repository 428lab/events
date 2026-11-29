import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Divider,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import { Link as RouterLink } from "react-router-dom";
import type { EventMemberWithUser, EventRole, ParticipationSlot } from "@eventer/shared";
import { EVENT_ROLES, meetProgress } from "@eventer/shared";
import {
  useEventMembers,
  useEventSlots,
  useMe,
  useSetAssignedSlot,
  useSetMemberSlotStatus,
  useStaffCancelMember,
  useSetAttendance,
  useSetEventMemberRole,
} from "../api/hooks.js";
import { errorMessage } from "../lib/errorMessage.js";
import { i18next } from "../i18n/index.js";
import { participationStatusLabel, roleLabel } from "../lib/format.js";
import { isMyMembership } from "../lib/eventMembership.js";
import { messageKey, type MessageKey } from "../lib/messageKey.js";
import { canDecideLottery, confirmOverCapacity } from "../lib/slotStatus.js";
import { StaffContactDialog } from "./StaffContactDialog.js";

/** ロール変更が断られた理由を、その場で直せる形の文言にする (#281)。
 * 何が起きたか（なぜ変えられないか）と、次に何をすればよいかまで書く。
 * ここに挙げないコードは共通の辞書 (#352) がそのまま面倒を見る */
export function roleChangeErrorMessage(err: unknown): string {
  return errorMessage(err, {
    default: i18next.t("eventDetail.roleErrorDefault"),
    last_staff: i18next.t("eventDetail.roleErrorLastStaff"),
    event_ended: i18next.t("eventDetail.roleErrorEventEnded"),
    not_found: i18next.t("eventDetail.roleErrorNotFound"),
  });
}

/** 出席チェックが断られた理由 (#286)。UI では確定でない人のチェックを無効にして
 * いるが、一覧を開いたまま抽選が走るなどで通ってしまうことがあるので、その場合も
 * 無言で失敗させない */
export function attendanceErrorMessage(err: unknown): string {
  return errorMessage(err, {
    default: i18next.t("eventDetail.attendanceErrorDefault"),
    not_confirmed: i18next.t("eventDetail.attendanceErrorNotConfirmed"),
    not_found: i18next.t("eventDetail.attendanceErrorNotFound"),
  });
}

/** 参加者一覧の出会いの絞り込み (#733)。URL の `?meets=` と同じ値 */
export type MeetFilter = "all" | "met" | "unmet";

/** 参加者一覧のカード。人数の見出しと、出席チェックモードの注意書きを添える。
 * 一覧そのものは誰にでも見せ、操作（ロール変更・出席チェック）だけ staff に出す。
 *
 * meetPartnerIds を渡したときだけ、出会った人数・「出会った」の印・絞り込みを出す (#733)。
 * 渡さなければ従来の表示のまま（運営ページなど） */
export function EventMemberList({
  eventId,
  isStaff,
  showManagementActions = true,
  attendanceCheck,
  meetPartnerIds = null,
  meetFilter = "all",
  onMeetFilterChange,
  meetUnmetAvailable = false,
  selfUserId,
}: {
  eventId: string;
  isStaff: boolean;
  showManagementActions?: boolean;
  attendanceCheck: boolean;
  /** 自分が出会った相手の ID。null・未指定なら出会いの表示を出さない */
  meetPartnerIds?: Set<string> | null;
  meetFilter?: MeetFilter;
  onMeetFilterChange?: (filter: MeetFilter) => void;
  /** 「まだ」の絞り込みを出すか（記録できる時間帯だけ）。false で unmet が来たら「すべて」として扱う */
  meetUnmetAvailable?: boolean;
  /** 自分のユーザー ID。件数の分母と印から自分を外すのに使う */
  selfUserId?: string;
}) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { data: members } = useEventMembers(eventId, true);
  const { data: slots } = useEventSlots(eventId);
  if (!members) return null;

  // 出会い (#733)。分母は自分以外の確定メンバー（スタッフ・審査員を含む）
  const meetOn = meetPartnerIds !== null;
  const selfId = selfUserId ?? me?.id;
  const isMet = (m: EventMemberWithUser) => m.userId !== selfId && meetPartnerIds?.has(m.userId) === true;
  const { total: othersCount, met: metCount } = meetProgress(members, meetPartnerIds ?? new Set(), selfId);
  const filter: MeetFilter = !meetOn || (meetFilter === "unmet" && !meetUnmetAvailable) ? "all" : meetFilter;
  // 絞り込みは枠ごとのまとまりの中にかける。「まだ」は確定メンバーだけで、
  // 出席チェックのあるイベントでは来場済みを先に、未来場を後ろに並べる
  const applyFilter = (items: EventMemberWithUser[]): EventMemberWithUser[] => {
    if (filter === "all") return items;
    if (filter === "met") return items.filter(isMet);
    const unmet = items.filter((m) => m.status === "confirmed" && m.userId !== selfId && !isMet(m));
    return attendanceCheck ? [...unmet.filter((m) => m.attended), ...unmet.filter((m) => !m.attended)] : unmet;
  };
  const shown = applyFilter(members);
  const notArrived = (m: EventMemberWithUser) => filter === "unmet" && attendanceCheck && !m.attended;

  // 申込枠と参加状態は別物。抽選前も保存済みの枠でまとめる (#530)。
  // スタッフ等は運営が並べた枠 (assignedSlotId) の下に出す。席は使わない
  const shownSlotId = (m: EventMemberWithUser) => m.slotId ?? m.assignedSlotId ?? null;
  const groups = (slots ?? []).map((slot) => ({
    id: slot.id,
    name: slot.name,
    members: applyFilter(members.filter((m) => shownSlotId(m) === slot.id)),
  }));
  const remaining = applyFilter(members.filter((m) => !slots?.some((slot) => slot.id === shownSlotId(m))));
  const memberList = (items: EventMemberWithUser[], label?: string) => (
    <List dense aria-label={label}>
      {items.map((m) => (
        <MemberRow
          key={m.id}
          eventId={eventId}
          member={m}
          isStaff={isStaff}
          showManagementActions={showManagementActions}
          attendanceCheck={attendanceCheck}
          isMe={isMyMembership(m, me)}
          slots={slots ?? []}
          met={isMet(m)}
          notArrived={notArrived(m)}
        />
      ))}
    </List>
  );

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap spacing={1} sx={{ mb: 0.5 }}>
          <Typography variant="h6">
            {t("eventDetail.participantsWithCount", { n: members.length })}
          </Typography>
          {/* 抽選の当落・まとめての当選は「申込者の管理」で。運営ページの一覧から直接行けるようにする */}
          {isStaff && showManagementActions && (slots?.length ?? 0) > 0 && (
            <Button size="small" variant="outlined" component={RouterLink} to={`/events/${eventId}/lottery`}>
              {t("staffOps.slotAdminOpen")}
            </Button>
          )}
        </Stack>
        {attendanceCheck && (
          <Alert severity="info" sx={{ mb: 1, py: 0 }}>
            {t(
              isStaff && showManagementActions
                ? "eventDetail.attendanceModeNoticeStaff"
                : "eventDetail.attendanceModeNotice",
            )}
          </Alert>
        )}
        {meetOn && (
          <Box sx={{ mb: 1 }}>
            <Typography variant="body2" fontWeight={700}>
              {t("eventDetail.meetProgress", { n: othersCount, m: metCount })}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={othersCount > 0 ? (metCount / othersCount) * 100 : 0}
              aria-label={t("eventDetail.meetProgress", { n: othersCount, m: metCount })}
              sx={{ my: 0.75, height: 6, borderRadius: 3 }}
            />
            <ToggleButtonGroup
              size="small"
              exclusive
              value={filter}
              onChange={(_, value: MeetFilter | null) => {
                if (value) onMeetFilterChange?.(value);
              }}
              aria-label={t("eventDetail.meetFilterLabel")}
              sx={{
                "& .MuiToggleButton-root.Mui-selected": {
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  "&:hover": { bgcolor: "primary.dark" },
                },
              }}
            >
              <ToggleButton value="all">{t("eventDetail.meetFilterAll")}</ToggleButton>
              <ToggleButton value="met">{t("eventDetail.meetFilterMet")}</ToggleButton>
              {meetUnmetAvailable && (
                <ToggleButton value="unmet">{t("eventDetail.meetFilterUnmet")}</ToggleButton>
              )}
            </ToggleButtonGroup>
          </Box>
        )}
        {meetOn && shown.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: "center" }}>
            {t(
              othersCount === 0
                ? "eventDetail.meetEmptyNoOthers"
                : filter === "met"
                  ? "eventDetail.meetEmptyNoneMet"
                  : "eventDetail.meetEmptyAllMet",
            )}
          </Typography>
        ) : groups.length > 0 ? (
          <>
            {groups.filter((group) => group.members.length > 0).map((group) => (
              <section key={group.id}>
                <Typography component="h3" variant="subtitle2" sx={{ mt: 1, overflowWrap: "anywhere" }}>
                  {t("eventDetail.slotHeadingWithCount", { name: group.name, n: group.members.length })}
                </Typography>
                {memberList(group.members, group.name)}
              </section>
            ))}
            {remaining.length > 0 && (
              <section>
                <Typography component="h3" variant="subtitle2" sx={{ mt: 1 }}>
                  {t("eventDetail.slotHeadingWithCount", { name: t("eventDetail.participantsOther"), n: remaining.length })}
                </Typography>
                {memberList(remaining, t("eventDetail.participantsOther"))}
              </section>
            )}
          </>
        ) : memberList(shown)}
      </CardContent>
    </Card>
  );
}

/** 参加者一覧の1行。staff にはロール変更メニューと出席チェックを出す */
export function MemberRow({
  eventId,
  member: m,
  isStaff,
  showManagementActions = true,
  attendanceCheck,
  isMe,
  slots = [],
  met = false,
  notArrived = false,
}: {
  eventId: string;
  member: EventMemberWithUser;
  isStaff: boolean;
  showManagementActions?: boolean;
  attendanceCheck: boolean;
  isMe: boolean;
  /** スタッフ等を並べる枠の候補。参加者の行では使わない */
  slots?: ParticipationSlot[];
  /** 自分が出会った相手の行か (#733)。自分の行には付けない */
  met?: boolean;
  /** 「まだ」の絞り込みで、まだ受付していない人か。薄く出して「未来場」を添える (#733) */
  notArrived?: boolean;
}) {
  const { t } = useTranslation();
  const setRole = useSetEventMemberRole(eventId);
  const setAssignedSlot = useSetAssignedSlot(eventId);
  const staffCancel = useStaffCancelMember(eventId);
  const [cancelError, setCancelError] = useState<MessageKey | null>(null);
  // 抽選枠の参加者は、ここからも当落を付けられる（「申込者の管理」と同じ API）
  const setSlotStatus = useSetMemberSlotStatus(eventId);
  const lotterySlot = slots.find((slot) => slot.id === m.slotId);
  const canDecide = canDecideLottery(m, lotterySlot);
  // 行ごとに持つ（ロール変更と同じ）。1つを全行で共有すると、続けて操作したとき
  // 後の行の結果が前の行のエラー表示を消してしまう (#286)
  const setAttendance = useSetAttendance(eventId);
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  // 運営からの個別の連絡（オーナー決定 2026-11-22）。ダイアログは開いたときだけ組み立てる
  const [contactOpen, setContactOpen] = useState(false);
  // 例外のまま持ち、表示するときに訳す (#369)
  const [roleError, setRoleError] = useState<unknown>(null);
  const [slotError, setSlotError] = useState<MessageKey | null>(null);
  // 枠を作る前から参加していたスタッフも、あとから枠の下へ移せる。参加者の枠は本人の申込で決まる
  const canAssignSlot = m.role !== "participant" && slots.length > 0;
  const assignTo = (slotId: string | null) => {
    setAnchor(null);
    if ((m.assignedSlotId ?? null) === slotId) return;
    setAssignedSlot.mutate(
      { userId: m.user.id, slotId },
      { onError: () => setSlotError(messageKey("eventDetail.assignSlotError")) },
    );
  };
  // 例外のまま持ち、表示するときに訳す (#369)
  const [attendError, setAttendError] = useState<unknown>(null);
  const showCheck = attendanceCheck && isStaff && showManagementActions;
  const memberName = m.user.globalName ?? m.user.username;
  /** 出席にできるのは参加確定の人だけ (#286)。staff/judge/observer は
   * ロール変更時に確定になる (#277) ので、ここで弾かれるのは
   * 落選・抽選申込中・キャンセル待ちの人だけ。
   * 既に出席が付いている行は、確定でなくても解除できるようチェックを触れる状態にする */
  const isConfirmed = m.status === "confirmed";
  const canAttend = isConfirmed || m.attended;
  const status = participationStatusLabel(m.status);
  const attendTitle = isConfirmed
    ? t("eventDetail.attendCheck")
    : m.attended
      ? t("eventDetail.attendUncheckOnly", { status })
      : t("eventDetail.attendNotConfirmed", { status });

  /** 一般参加者に戻すのは参加の取消 (#281)。申込が無言で消えるのを防ぐため、
   * この遷移だけ確認を挟む。他のロールへの変更は破壊的ではないので挟まない */
  const confirmRoleChange = (r: EventRole): boolean =>
    r !== "participant" ||
    window.confirm(t("eventDetail.demoteConfirm", { name: memberName }));
  const attendChip =
    attendanceCheck && m.attended ? (
      <Chip
        size="small"
        color="success"
        label={t("eventDetail.attendedChip")}
        sx={{ height: 18, fontSize: 10 }}
      />
    ) : null;

  const actions = (
        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
          {met && (
            <Chip
              size="small"
              color="primary"
              icon={<CheckIcon />}
              label={t("eventDetail.metChip")}
              sx={{ height: 18, fontSize: 10, "& .MuiChip-icon": { fontSize: 12 } }}
            />
          )}
          {notArrived && (
            <Chip
              size="small"
              variant="outlined"
              label={t("eventDetail.notArrivedChip")}
              sx={{ height: 18, fontSize: 10 }}
            />
          )}
          {showCheck ? (
            /* 押せない理由はその場で読めるようにする。無効なチェックボックスだけ
               置くと「押しても何も起きない」に見えるため (#286) */
            <Tooltip
              title={attendTitle}
              enterTouchDelay={0}
              leaveTouchDelay={5000}
            >
              {/* 無効なチェックボックスはフォーカスを受け取らないので、包む span を
                  フォーカス可能にする。そうしないとキーボードだけでは理由を読めない */}
              <span
                tabIndex={canAttend ? undefined : 0}
                aria-label={canAttend ? undefined : attendTitle}
              >
                <Checkbox
                  edge="end"
                  size="small"
                  icon={<CheckCircleOutlineIcon />}
                  checkedIcon={<CheckCircleIcon />}
                  checked={m.attended}
                  disabled={setAttendance.isPending || !canAttend}
                  onChange={(e) =>
                    setAttendance.mutate(
                      { userId: m.user.id, attended: e.target.checked },
                      { onError: (err) => setAttendError(err) },
                    )
                  }
                  inputProps={{ "aria-label": attendTitle }}
                />
              </span>
            </Tooltip>
          ) : (
            attendChip
          )}
          {/* 断られた理由は画面に出す（一覧を開いたまま状態が変わった場合） */}
          <Snackbar
            open={attendError !== null}
            autoHideDuration={8000}
            onClose={() => setAttendError(null)}
            message={attendError !== null ? attendanceErrorMessage(attendError) : ""}
          />
          {/* 自分自身のロールは誤操作防止のため変更不可。並べる枠だけは自分の行でも選べる */}
          {isStaff && showManagementActions && (!isMe || canAssignSlot) && (
            <>
              <IconButton
                size="small"
                onClick={(e) => setAnchor(e.currentTarget)}
                title={t(isMe ? "eventDetail.assignSlotHeading" : "eventDetail.changeRole")}
              >
                <MoreVertIcon fontSize="small" />
              </IconButton>
              <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                {/* 連絡がつかない登壇者などに、運営から1人に連絡する。返信はイベントの問い合わせに届く */}
                {!isMe && [
                  <MenuItem
                    key="contact"
                    onClick={() => {
                      setAnchor(null);
                      setContactOpen(true);
                    }}
                  >
                    <MailOutlineIcon fontSize="small" sx={{ mr: 1 }} />
                    {t("eventInquiry.contactMember")}
                  </MenuItem>,
                  <Divider key="contact-divider" />,
                ]}
                {!isMe && EVENT_ROLES.map((r) => (
                  <MenuItem
                    key={r}
                    selected={m.role === r}
                    disabled={setRole.isPending}
                    onClick={() => {
                      setAnchor(null);
                      if (r === m.role || !confirmRoleChange(r)) return;
                      setRole.mutate(
                        { userId: m.user.id, role: r },
                        { onError: (e) => setRoleError(e) },
                      );
                    }}
                  >
                    {roleLabel(r as EventRole)}
                    {m.role === r && (
                      <CheckIcon fontSize="small" sx={{ ml: 0.5 }} />
                    )}
                  </MenuItem>
                ))}
                {/* 当日・開始後に「行けない」と連絡があった人を、無断欠席ではなく直前キャンセルとして残す。
                    受付済み（出席）の人は来ていたので出さない */}
                {!isMe && m.role === "participant" && m.status === "confirmed" && !m.attended && [
                  <Divider key="cancel-divider" />,
                  <MenuItem
                    key="staff-cancel"
                    disabled={staffCancel.isPending}
                    onClick={() => {
                      setAnchor(null);
                      if (!window.confirm(t("eventDetail.staffCancelConfirm", { name: memberName }))) return;
                      staffCancel.mutate(m.user.id, { onError: () => setCancelError(messageKey("eventDetail.staffCancelError")) });
                    }}
                  >
                    {t("eventDetail.staffCancel")}
                  </MenuItem>,
                ]}
                {/* 抽選の当落。今と違う側だけ出す（申込中なら両方、当選なら落選だけ、落選なら当選だけ） */}
                {canDecide && lotterySlot && [
                  <Divider key="lottery-divider" />,
                  <ListSubheader key="lottery-heading" sx={{ lineHeight: "32px", bgcolor: "transparent" }}>
                    {t("staffOps.slotMenuHeading")}
                  </ListSubheader>,
                  ...(m.status !== "confirmed"
                    ? [
                        <MenuItem
                          key="lottery-win"
                          disabled={setSlotStatus.isPending}
                          onClick={() => {
                            setAnchor(null);
                            if (!confirmOverCapacity(lotterySlot, [memberName])) return;
                            setSlotStatus.mutate(
                              { slotId: lotterySlot.id, userId: m.user.id, status: "confirmed" },
                              { onError: () => setSlotError(messageKey("staffOps.slotStatusChangeFailed", { name: memberName })) },
                            );
                          }}
                        >
                          {t("staffOps.slotMenuWin")}
                        </MenuItem>,
                      ]
                    : []),
                  ...(m.status !== "lost"
                    ? [
                        <MenuItem
                          key="lottery-lose"
                          disabled={setSlotStatus.isPending}
                          onClick={() => {
                            setAnchor(null);
                            if (!window.confirm(t("staffOps.slotMenuLoseConfirm", { name: memberName }))) return;
                            setSlotStatus.mutate(
                              { slotId: lotterySlot.id, userId: m.user.id, status: "lost" },
                              { onError: () => setSlotError(messageKey("staffOps.slotStatusChangeFailed", { name: memberName })) },
                            );
                          }}
                        >
                          {t("staffOps.slotMenuLose")}
                        </MenuItem>,
                      ]
                    : []),
                ]}
                {canAssignSlot && [
                  ...(isMe ? [] : [<Divider key="assign-divider" />]),
                  <ListSubheader key="assign-heading" sx={{ lineHeight: "32px", bgcolor: "transparent" }}>
                    {t("eventDetail.assignSlotHeading")}
                  </ListSubheader>,
                  ...slots.map((slot) => (
                    <MenuItem
                      key={`assign-${slot.id}`}
                      selected={m.assignedSlotId === slot.id}
                      disabled={setAssignedSlot.isPending}
                      onClick={() => assignTo(slot.id)}
                    >
                      {slot.name}
                      {m.assignedSlotId === slot.id && <CheckIcon fontSize="small" sx={{ ml: 0.5 }} />}
                    </MenuItem>
                  )),
                  <MenuItem
                    key="assign-none"
                    selected={!m.assignedSlotId}
                    disabled={setAssignedSlot.isPending}
                    onClick={() => assignTo(null)}
                  >
                    {t("eventDetail.assignSlotNone")}
                    {!m.assignedSlotId && <CheckIcon fontSize="small" sx={{ ml: 0.5 }} />}
                  </MenuItem>,
                ]}
              </Menu>
              {contactOpen && (
                <StaffContactDialog
                  eventId={eventId}
                  userId={m.user.id}
                  name={memberName}
                  onClose={() => setContactOpen(false)}
                />
              )}
              <Snackbar
                open={Boolean(slotError)}
                autoHideDuration={8000}
                onClose={() => setSlotError(null)}
                message={slotError ? t(slotError.key, slotError.params) : ""}
              />
              <Snackbar
                open={Boolean(cancelError)}
                autoHideDuration={8000}
                onClose={() => setCancelError(null)}
                message={cancelError ? t(cancelError.key, cancelError.params) : ""}
              />
              {/* 断られた理由は画面に出す。出さないと「押しても何も起きない」に見える */}
              <Snackbar
                open={roleError !== null}
                autoHideDuration={8000}
                onClose={() => setRoleError(null)}
                message={roleError !== null ? roleChangeErrorMessage(roleError) : ""}
              />
            </>
          )}
        </Stack>
  );

  return (
    // secondaryAction は行と内側のボタンに固定余白を二重に取るため使わない。
    // 操作は通常のflex項目にして、実際に必要な幅だけを名前から差し引く (#497)。
    <ListItem disableGutters disablePadding sx={notArrived ? { opacity: 0.5 } : undefined}>
      <ListItemButton
        component={RouterLink}
        to={`/users/${m.user.username}`}
        sx={{ borderRadius: 1, minWidth: 0, px: 1 }}
      >
        <ListItemAvatar>
          <Avatar
            src={m.user.avatarUrl ?? undefined}
            alt={m.user.globalName ?? m.user.username}
          >
            {(m.user.globalName ?? m.user.username).charAt(0)}
          </Avatar>
        </ListItemAvatar>
        <ListItemText
          primary={m.user.globalName ?? m.user.username}
          secondary={roleLabel(m.role) + t("common.dotSeparator") + status}
          primaryTypographyProps={{ sx: { overflowWrap: "anywhere" } }}
        />
      </ListItemButton>
      {actions}
    </ListItem>
  );
}
