/**
 * 翻訳キーの置き場 (#352)。
 *
 * **画面・サーバー・メールで同じものを見る**ので shared に置いてある
 * （後の段階で通知とメールもここを引く）。i18next などのライブラリには
 * 依存させない。ここが持つのはただの入れ子オブジェクト。
 *
 * 追加するときは `messages/` に**領域ごとのファイル**を作り、その中に
 * 日本語と英語を並べて書く。片方だけ足すと型で落ちる。
 */
import { adminSettings } from "./messages/adminSettings.js";
import { deckAgent } from "./messages/deckAgent.js";
import { deckImport, deckImportIssue, deckImportField, deckImportPdf } from "./messages/deckImport.js";
import { eventAccess } from "./messages/eventAccess.js";
import { common } from "./messages/common.js";
import { cohost } from "./messages/cohost.js";
import { community } from "./messages/community.js";
import { egg } from "./messages/egg.js";
import { errors } from "./messages/errors.js";
import { eventDetail } from "./messages/eventDetail.js";
import { eventForm } from "./messages/eventForm.js";
import { eventManagement } from "./messages/eventManagement.js";
import { eventRun } from "./messages/eventRun.js";
import { eventSocial } from "./messages/eventSocial.js";
import { home } from "./messages/home.js";
import { events } from "./messages/events.js";
import { inquiries, inquiryStatus } from "./messages/inquiries.js";
import { eventInquiry } from "./messages/eventInquiry.js";
import { kpi } from "./messages/kpi.js";
import { labels } from "./messages/labels.js";
import { blueskyError, login } from "./messages/login.js";
import { meet, meetFailure } from "./messages/meet.js";
import { nav } from "./messages/nav.js";
import { notifications } from "./messages/notifications.js";
import { notices } from "./messages/notices.js";
import { savedDefaults } from "./messages/savedDefaults.js";
import { communityRole, profile } from "./messages/profile.js";
import { preSurvey } from "./messages/preSurvey.js";
import { schedule } from "./messages/schedule.js";
import { talkMaterials } from "./messages/talkMaterials.js";
import { linkError, settings } from "./messages/settings.js";
import { studio } from "./messages/studio.js";
import { warikan } from "./messages/warikan.js";
import { teams } from "./messages/teams.js";
import { webhooks } from "./messages/webhooks.js";
import { themeName } from "./messages/theme.js";
import {
  venue,
  venueOfferError,
  venueOfferStatus,
} from "./messages/venue.js";
import {
  broadcastSegment,
  broadcastSegmentNote,
  staffInviteError,
  staffInviteStatus,
  staffOps,
} from "./messages/staffOps/index.js";
import type { AppLanguage } from "./languages.js";

export * from "./languages.js";

/**
 * 運営画面の文言は画面ごとのファイルに分かれている (#466)。繋ぎ目で
 * キーが重なっていないことを数えるテストのために、断片のまま出しておく。
 */
export { staffOpsParts } from "./messages/staffOps/index.js";

/**
 * 言語ごとの辞書。i18next には `resources` としてこのまま渡せる形。
 *
 * 名前空間は2種類ある。`common` や `settings` のように**画面の文言**をまとめた
 * ものと、`errors` `role` `linkError` のように**サーバーが返すコードで引く表**。
 * 後者はキーがコードそのもの（snake_case）で、`tDynamic` から引く。
 */
export const translations = {
  ja: {
    common: common.ja,
    eventAccess: eventAccess.ja,
    nav: nav.ja,
    themeName: themeName.ja,
    login: login.ja,
    blueskyError: blueskyError.ja,
    events: events.ja,
    home: home.ja,
    egg: egg.ja,
    eventDetail: eventDetail.ja,
    eventForm: eventForm.ja,
    eventRun: eventRun.ja,
    eventManagement: eventManagement.ja,
    eventSocial: eventSocial.ja,
    schedule: schedule.ja,
    talkMaterials: talkMaterials.ja,
    preSurvey: preSurvey.ja,
    staffOps: staffOps.ja,
    staffInviteError: staffInviteError.ja,
    staffInviteStatus: staffInviteStatus.ja,
    broadcastSegment: broadcastSegment.ja,
    broadcastSegmentNote: broadcastSegmentNote.ja,
    errors: errors.ja,
    settings: settings.ja,
    linkError: linkError.ja,
    notifications: notifications.ja,
    notices: notices.ja,
    savedDefaults: savedDefaults.ja,
    inquiries: inquiries.ja,
    inquiryStatus: inquiryStatus.ja,
    eventInquiry: eventInquiry.ja,
    community: community.ja,
    cohost: cohost.ja,
    venue: venue.ja,
    venueOfferStatus: venueOfferStatus.ja,
    venueOfferError: venueOfferError.ja,
    profile: profile.ja,
    communityRole: communityRole.ja,
    meet: meet.ja,
    meetFailure: meetFailure.ja,
    studio: studio.ja,
    deckAgent: deckAgent.ja,
    deckImport: deckImport.ja,
    deckImportIssue: deckImportIssue.ja,
    deckImportField: deckImportField.ja,
    deckImportPdf: deckImportPdf.ja,
    kpi: kpi.ja,
    adminSettings: adminSettings.ja,
    warikan: warikan.ja,
    teams: teams.ja,
    webhooks: webhooks.ja,
    ...labels.ja,
  },
  en: {
    common: common.en,
    eventAccess: eventAccess.en,
    nav: nav.en,
    themeName: themeName.en,
    login: login.en,
    blueskyError: blueskyError.en,
    events: events.en,
    home: home.en,
    egg: egg.en,
    eventDetail: eventDetail.en,
    eventForm: eventForm.en,
    eventRun: eventRun.en,
    eventManagement: eventManagement.en,
    eventSocial: eventSocial.en,
    schedule: schedule.en,
    talkMaterials: talkMaterials.en,
    preSurvey: preSurvey.en,
    staffOps: staffOps.en,
    staffInviteError: staffInviteError.en,
    staffInviteStatus: staffInviteStatus.en,
    broadcastSegment: broadcastSegment.en,
    broadcastSegmentNote: broadcastSegmentNote.en,
    errors: errors.en,
    settings: settings.en,
    linkError: linkError.en,
    notifications: notifications.en,
    notices: notices.en,
    savedDefaults: savedDefaults.en,
    inquiries: inquiries.en,
    inquiryStatus: inquiryStatus.en,
    eventInquiry: eventInquiry.en,
    community: community.en,
    cohost: cohost.en,
    venue: venue.en,
    venueOfferStatus: venueOfferStatus.en,
    venueOfferError: venueOfferError.en,
    profile: profile.en,
    communityRole: communityRole.en,
    meet: meet.en,
    meetFailure: meetFailure.en,
    studio: studio.en,
    deckAgent: deckAgent.en,
    deckImport: deckImport.en,
    deckImportIssue: deckImportIssue.en,
    deckImportField: deckImportField.en,
    deckImportPdf: deckImportPdf.en,
    kpi: kpi.en,
    adminSettings: adminSettings.en,
    warikan: warikan.en,
    teams: teams.en,
    webhooks: webhooks.en,
    ...labels.en,
  },
} satisfies Record<AppLanguage, Record<string, Record<string, string>>>;

/** 日本語の辞書がキーの source。英語に無いキーは日本語に落ちる */
export type TranslationResource = (typeof translations)["ja"];
