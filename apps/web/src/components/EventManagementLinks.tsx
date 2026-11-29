import type { ReactNode } from "react";
import type { ParseKeys } from "i18next";
import { Badge, Button, Stack } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useEventInquiryUnreadCount } from "../api/inquiryHooks.js";
import HowToRegOutlinedIcon from "@mui/icons-material/HowToRegOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import AssignmentIndOutlinedIcon from "@mui/icons-material/AssignmentIndOutlined";
import BadgeIcon from "@mui/icons-material/Badge";
import BarChartIcon from "@mui/icons-material/BarChart";
import CampaignIcon from "@mui/icons-material/Campaign";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import ChecklistIcon from "@mui/icons-material/Checklist";
import EditIcon from "@mui/icons-material/Edit";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import LiveTvIcon from "@mui/icons-material/LiveTv";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import QrCodeScannerIcon from "@mui/icons-material/QrCodeScanner";

/** 運営メニューの区切り (#613)。並びはこの順 */
export const MANAGEMENT_LINK_GROUPS = [
  { key: "content", labelKey: "eventManagement.groupContent" },
  { key: "comms", labelKey: "eventManagement.groupComms" },
  { key: "day", labelKey: "eventManagement.groupDay" },
  { key: "review", labelKey: "eventManagement.groupReview" },
] as const satisfies readonly { key: string; labelKey: ParseKeys }[];

export interface ManagementLink {
  path: string;
  labelKey: ParseKeys;
  icon: ReactNode;
  group: (typeof MANAGEMENT_LINK_GROUPS)[number]["key"];
  show: boolean;
  badge?: number;
}

/**
 * 運営ページのボタン列と、詳細ページの「運営」メニュー (#613) が共有する項目の定義。
 * 項目と表示条件はここ1か所に置き、2か所で食い違わないようにする。
 */
export function managementLinks({ isStaff, attendanceCheck, chatAvailable, inquiryUnread, hasSlots = false }: {
  isStaff: boolean; attendanceCheck: boolean; chatAvailable: boolean; inquiryUnread?: number;
  /** 参加者が申し込む参加枠があるイベントだけ「申込者の管理」を出す（抽選の当落・先着の繰り上げ）。
   * event.capacityTotal が null でない＝運営専用でない枠がある（枠の一覧を取りに行かずに分かる） */
  hasSlots?: boolean;
}): ManagementLink[] {
  if (!isStaff) return [];
  const links: ManagementLink[] = [
    { path: "edit", labelKey: "common.edit", icon: <EditIcon />, group: "content", show: isStaff },
    // ここから運営用（myRole === "staff" のときだけ。isAdmin は混ぜない #275）
    { path: "live/control", labelKey: "eventDetail.live", icon: <LiveTvIcon />, group: "day", show: isStaff },
    { path: "broadcast", labelKey: "eventDetail.broadcast", icon: <CampaignIcon />, group: "comms", show: isStaff },
    { path: "inquiries", labelKey: "eventInquiry.manageTitle", icon: <MailOutlineIcon />, group: "comms", show: isStaff, badge: inquiryUnread },
    { path: "todos", labelKey: "staffOps.todoTitle", icon: <ChecklistIcon />, group: "review", show: isStaff },
    { path: "staff-chat", labelKey: "staffOps.staffChatTitle", icon: <ForumOutlinedIcon />, group: "comms", show: isStaff },
    { path: "staffing", labelKey: "staffOps.dutyTitle", icon: <AssignmentIndOutlinedIcon />, group: "day", show: isStaff },
    { path: "prize-desk", labelKey: "staffOps.prizeDeskTitle", icon: <CardGiftcardIcon />, group: "day", show: isStaff },
    { path: "meet-ranking/staff", labelKey: "staffOps.meetRankingTitle", icon: <HandshakeOutlinedIcon />, group: "day", show: isStaff },
    { path: "bingo/control", labelKey: "staffOps.bingoControlTitle", icon: <CasinoOutlinedIcon />, group: "day", show: isStaff },
    // 参加アンケート（申込のときの質問と回答）。開催前アンケート（URLで配るもの）と並べる（オーナー 2026-11-28）
    { path: "survey", labelKey: "staffOps.surveyPageTitle", icon: <AssignmentOutlinedIcon />, group: "content", show: isStaff },
    { path: "pre-survey", labelKey: "staffOps.preSurveyTitle", icon: <PollOutlinedIcon />, group: "content", show: isStaff },
    // 抽選の当落・先着のキャンセル待ちの確定。以前は編集ページの参加枠の奥にしか入口が無かった
    { path: "lottery", labelKey: "staffOps.slotAdminOpen", icon: <HowToRegOutlinedIcon />, group: "content", show: isStaff && hasSlots },
    { path: "stats", labelKey: "eventDetail.stats", icon: <BarChartIcon />, group: "review", show: isStaff },
    {
      path: "checkin",
      labelKey: "eventDetail.checkin",
      icon: <QrCodeScannerIcon />,
      group: "day",
      show: isStaff && attendanceCheck,
    },
    { path: "name-cards", labelKey: "eventDetail.nameCards", icon: <BadgeIcon />, group: "day", show: isStaff },
    { path: "chat", labelKey: "eventManagement.chat", icon: <ForumOutlinedIcon />, group: "comms", show: chatAvailable },
  ];
  return links.filter((link) => link.show);
}

/** Existing dedicated operations; access is still governed by the real event role. */
export function EventManagementLinks({ eventId, isStaff, attendanceCheck, chatAvailable, hasSlots = false }: {
  eventId: string; isStaff: boolean; attendanceCheck: boolean; chatAvailable: boolean; hasSlots?: boolean;
}) {
  const { t } = useTranslation();
  // 主催者あての問い合わせの未読数 (D-EVENT-CONTACT)。スタッフのときだけ取りに行く
  const { data: inquiryUnread = 0 } = useEventInquiryUnreadCount(eventId, isStaff);
  if (!isStaff) return null;
  const links = managementLinks({ isStaff, attendanceCheck, chatAvailable, inquiryUnread, hasSlots });
  return <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
    {links.map((link) => <Badge key={link.path} color="error" badgeContent={link.badge ?? 0} max={99}>
      <Button component={RouterLink} to={`/events/${eventId}/${link.path}`} variant="outlined" startIcon={link.icon}>
        {t(link.labelKey)}
      </Button>
    </Badge>)}
  </Stack>;
}
