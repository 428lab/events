/**
 * 管理者向け運用設定画面 (AdminSettingsPage) の文言。
 *
 * 画面本体は現状 ja ハードコードで、ここには #460 で足したリレー要件の
 * 1文だけがある（ページ全体の i18n 化は別 issue のスコープ）。
 * 管理者・スタッフ向け画面なので技術名（NIP-42/NIP-70）をそのまま書いてよい
 * （「UI に技術名を出さない」方針は参加者向け文言のルール）。
 */
const ja = {
  relayRequirements:
    "カスタムリレーは NIP-42（接続認証）と NIP-70（保護イベント）への対応が必須です。対応していないリレーでは、チャンネルの開設や発言の書き込みが拒否されます。",
  operatorsTitle: "運用者",
  operatorsHelp:
    "運用者は、この画面を含む管理機能をすべて使えます（全イベントの運営、問い合わせ・通報への対応、KPI など）。ログイン方法は問いません。設定ファイルの運用者は、ここからは外せません。運用者が最後の1人のときは外せません。",
  operatorsSourceConfig: "設定ファイル",
  operatorsSourceAdded: "追加",
  operatorsAddedBy: "{{name}} さんが {{date}} に追加",
  operatorsAddedAt: "{{date}} に追加",
  operatorsUsernameLabel: "追加するユーザー（名前かハンドルで検索）",
  operatorsNoCandidates: "見つかりません",
  operatorsAlready: "運用者です",
  operatorsAdd: "運用者に追加",
  operatorsRemove: "外す",
  operatorsRemoveConfirm: "{{name}} さんを運用者から外しますか？",
  operatorsAdded: "{{name}} さんを運用者に追加しました。",
  operatorsErrorNotFound: "そのハンドルのユーザーが見つかりません。",
  operatorsErrorAlready: "そのユーザーはすでに運用者です。",
  operatorsErrorLast: "最後の運用者は外せません。",
  operatorsErrorConfig: "設定ファイルの運用者は、ここからは外せません。",
  operatorsErrorGeneric: "保存に失敗しました。",
  operatorsLoading: "読み込み中…",
} as const;

const en: Record<keyof typeof ja, string> = {
  relayRequirements:
    "Custom relays must support NIP-42 (connection auth) and NIP-70 (protected events). Relays without them will reject opening chat rooms and posting messages.",
  operatorsTitle: "Operators",
  operatorsHelp:
    "Operators can use every admin feature, including this page (managing any event, inquiries and reports, KPIs, and more). Any sign-in method works. Operators from the config file can't be removed here. The last operator can't be removed.",
  operatorsSourceConfig: "Config file",
  operatorsSourceAdded: "Added",
  operatorsAddedBy: "Added by {{name}} on {{date}}",
  operatorsAddedAt: "Added on {{date}}",
  operatorsUsernameLabel: "User to add (search by name or handle)",
  operatorsNoCandidates: "No matches",
  operatorsAlready: "Already an operator",
  operatorsAdd: "Add as operator",
  operatorsRemove: "Remove",
  operatorsRemoveConfirm: "Remove {{name}} from the operators?",
  operatorsAdded: "Added {{name}} as an operator.",
  operatorsErrorNotFound: "No user with that handle.",
  operatorsErrorAlready: "That user is already an operator.",
  operatorsErrorLast: "The last operator can't be removed.",
  operatorsErrorConfig: "Operators from the config file can't be removed here.",
  operatorsErrorGeneric: "Couldn't save.",
  operatorsLoading: "Loading…",
};

export const adminSettings = { ja, en };
