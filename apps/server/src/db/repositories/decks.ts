import type {
  CreateDeckInput,
  Deck,
  DeckContent,
  DeckSummary,
  UpdateDeckInput,
} from "@eventer/shared";
import { batch, many, one, run, runCount } from "../client.js";
import { eventViewSql } from "../../auth/eventAccess.js";
import { adminIds } from "./eventAccessInvites.js";
import { deckShownOnProfileSql, deckViewsSql } from "./profileDecks.js";

interface DeckRow {
  id: string;
  slug: string;
  owner_id: string;
  title: string;
  content: string;
  created_at: number;
  updated_at: number;
  /** チームのスライドなら結び付いたチーム (0118) */
  team_entry_id: string | null;
  revision: number;
  last_saved_by: string | null;
  /** OG 画像の版と、それを作ったときの1枚目（0133） */
  og_image_version: number | null;
  og_image_slide: string | null;
}

/** そのデッキを編集できるか (docs/team-participation.md「チームのスライド」)。
 * - 個人のデッキ: 持ち主だけ
 * - チームのスライド: そのチームの**いまの**メンバー（チーム参加のコンテストで、イベントを見られる人）。
 *   作った人（owner_id）に特別な権限は無い。抜けたら編集できなくなり、入ったら編集できる
 * - イベントが終わったら（日程調整中でなく ends_at を過ぎたら）チームのスライドは誰も編集できない。
 *   見る・書き出すだけになる（オーナー決定 2026-11-03。「終わった」は eventAccessExit.ts と同じ判定）
 * - AI に書いてもらっている間（そのチームのスライドに有効な AI 用トークンがある間）は、メンバーも
 *   編集できない（オーナー決定 2026-11-04、docs/agent-deck-token.md「チームのスライド」）。
 *   個人のデッキも、AI に直してもらっている間（edit_deck_id のトークンが有効な間）は持ち主も編集できない
 *   （オーナー決定 2026-11-28、§4c）。
 *   取り消すか期限が切れたら、また編集できる。この判定を通る編集用の GET・保存・画像・同期の鍵が
 *   まとめて止まる
 * 引数は editableArgs(userId) の順。`d` はデッキ表の別名 */
export function deckEditableSql(d: string, agentLock = true): string {
  // AI のロック: チームのスライド（team_deck_id）も、AI に直してもらっている個人のデッキ（edit_deck_id、
  // docs/agent-deck-token.md §4c）も、有効なトークンがある間は編集できない
  const lock = agentLock
    ? `NOT EXISTS (SELECT 1 FROM deck_agent_token agent_lock
      WHERE (agent_lock.team_deck_id = ${d}.id OR agent_lock.edit_deck_id = ${d}.id)
        AND agent_lock.revoked_at IS NULL AND agent_lock.expires_at > ?) AND`
    : "";
  return `(${lock} ((${d}.team_entry_id IS NULL AND ${d}.owner_id = ?)
    OR (${d}.team_entry_id IS NOT NULL AND EXISTS (SELECT 1 FROM entry edit_entry
      JOIN event edit_event ON edit_event.id = edit_entry.event_id
        AND edit_event.contest_mode = 1 AND edit_event.participation_type = 'team'
        AND (edit_event.scheduling = 1 OR edit_event.ends_at >= ?)
      JOIN entry_member edit_member ON edit_member.entry_id = edit_entry.id
      JOIN user edit_user ON edit_user.id = edit_member.user_id AND edit_user.deleted_at IS NULL
      WHERE edit_entry.id = ${d}.team_entry_id AND edit_entry.kind = 'team'
        AND edit_member.user_id = ?
        AND ${eventViewSql("edit_event", "edit_user.id", "?")}))))`;
}
export const editableArgs = (userId: string, agentLock = true) => {
  const now = Date.now();
  return agentLock ? [now, userId, now, userId, adminIds()] : [userId, now, userId, adminIds()];
};

/** 同時編集の鍵を作り直す文の頭（docs/team-deck-live-sync.md §4.2）。後ろに `(SELECT deck の id …)` を続ける。
 * 編集できる人が減りうる経路（行は残るが deckEditableSql を通らなくなるもの）が、その batch に足す。
 * entry_member の行が消える経路は 0119 のトリガーが同じ更新をする */
export const ROTATE_DECK_SYNC_KEY_SQL =
  "UPDATE deck_sync_key SET version = version + 1, secret = lower(hex(randomblob(32))) WHERE deck_id IN ";

interface EditRow extends DeckRow {
  editable: number;
  /** AI のロックを見なければ編集できる（＝いまは AI が書いているだけ） */
  member_editable: number;
  agent_expires_at: number | null;
  agent_issuer_id: string | null;
  agent_issuer_name: string | null;
  team_name: string | null;
  team_event_id: string | null;
  saver_name: string | null;
  /** 「AIの変更を取り消す」で戻せる中身があればその時刻（deck_ai_backup） */
  ai_backup_at: number | null;
}

/** 編集画面に返す形。チームと最後に保存した人を足す（公開の閲覧では返さない） */
function toEditDeck(row: EditRow): Deck {
  return {
    ...toDeck(row),
    team: row.team_entry_id && row.team_event_id
      ? { entryId: row.team_entry_id, eventId: row.team_event_id, name: row.team_name ?? "" }
      : null,
    lastSavedBy: row.last_saved_by && row.saver_name ? { id: row.last_saved_by, name: row.saver_name } : null,
    aiBackupAt: row.ai_backup_at,
    ogImageSlide: row.og_image_slide ?? null,
  };
}

/** AI に書いてもらっている間のチームのスライド（docs/agent-deck-token.md「チームのスライド」） */
export interface DeckAgentLock {
  expiresAt: number;
  /** 発行した人の表示名だけ（id は返さない） */
  issuedBy: { name: string } | null;
  /** team: チームのスライド（取り消しはチームのカードから）／deck: AI に直してもらっている個人のデッキ（§4c） */
  scope: "team" | "deck";
}

export type DeckEditLookup =
  | { status: "ok"; deck: Deck }
  | { status: "not_found" }
  | { status: "forbidden" }
  | { status: "agent_writing"; lock: DeckAgentLock };

function agentLockOf(row: EditRow): DeckAgentLock {
  return {
    expiresAt: row.agent_expires_at!,
    issuedBy: row.agent_issuer_id ? { name: row.agent_issuer_name ?? "" } : null,
    scope: row.team_entry_id ? "team" : "deck",
  };
}

function parseContent(json: string): DeckContent {
  try {
    const v = JSON.parse(json);
    return v && Array.isArray(v.slides) ? v : { slides: [] };
  } catch {
    return { slides: [] };
  }
}

function toDeck(row: DeckRow): Deck {
  return {
    id: row.id,
    slug: row.slug,
    ownerId: row.owner_id,
    title: row.title,
    content: parseContent(row.content),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision,
    ogImageVersion: row.og_image_version ?? null,
  };
}

function genSlug(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
}

export const decksRepo = {
  async findById(id: string): Promise<Deck | null> {
    const row = await one<DeckRow>("SELECT * FROM deck WHERE id = ?", id);
    return row ? toDeck(row) : null;
  },

  async isTeamDeck(id: string): Promise<boolean> {
    return Boolean(await one<{ id: string }>("SELECT id FROM deck WHERE id = ? AND team_entry_id IS NOT NULL", id));
  },

  async findBySlug(slug: string): Promise<Deck | null> {
    const row = await one<DeckRow>("SELECT * FROM deck WHERE slug = ?", slug);
    return row ? toDeck(row) : null;
  },

  /** 複数の slug をまとめて読む（イベントページの「発表スライド」。エントリーごとに読まない） */
  async findBySlugs(slugs: readonly string[]): Promise<Deck[]> {
    if (slugs.length === 0) return [];
    const rows = await many<DeckRow>(
      `SELECT * FROM deck WHERE slug IN (${slugs.map(() => "?").join(",")})`,
      ...slugs,
    );
    return rows.map(toDeck);
  },

  /** 編集用の取得。編集できない人には中身を返さない */
  async findForEdit(id: string, userId: string): Promise<DeckEditLookup> {
    const row = await one<EditRow>(
      `SELECT d.*, CASE WHEN ${deckEditableSql("d")} THEN 1 ELSE 0 END AS editable,
              CASE WHEN ${deckEditableSql("d", false)} THEN 1 ELSE 0 END AS member_editable,
              en.name AS team_name, en.event_id AS team_event_id,
              COALESCE(saver.global_name, saver.username) AS saver_name,
              agent_tok.expires_at AS agent_expires_at, issuer.id AS agent_issuer_id,
              COALESCE(issuer.global_name, issuer.username) AS agent_issuer_name,
              (SELECT created_at FROM deck_ai_backup WHERE deck_id = d.id) AS ai_backup_at
         FROM deck d
         LEFT JOIN entry en ON en.id = d.team_entry_id
         LEFT JOIN user saver ON saver.id = d.last_saved_by AND saver.deleted_at IS NULL
         LEFT JOIN deck_agent_token agent_tok ON (agent_tok.team_deck_id = d.id OR agent_tok.edit_deck_id = d.id)
           AND agent_tok.revoked_at IS NULL AND agent_tok.expires_at > ?
         LEFT JOIN user issuer ON issuer.id = agent_tok.owner_id AND issuer.deleted_at IS NULL
        WHERE d.id = ?`,
      ...editableArgs(userId),
      ...editableArgs(userId, false),
      Date.now(),
      id,
    );
    if (!row) return { status: "not_found" };
    // メンバー（個人のデッキなら持ち主）でも、AI に書いてもらっている間は中身を返さない（取り消すか期限が切れるまで）
    if (!row.editable && row.member_editable && row.agent_expires_at !== null) {
      return { status: "agent_writing", lock: agentLockOf(row) };
    }
    if (!row.editable) return { status: "forbidden" };
    return { status: "ok", deck: toEditDeck(row) };
  },

  /** 同時編集の鍵（今の世代）。チームのスライドを**いま編集できる人**にだけ返す。
   * 作るのも読むのも編集判定と同じ文の中で行う（N1: 判定と読み取りの間に「抜ける＋作り直し」が
   * 確定しても、抜けた人に新しい鍵は渡らない）。編集できなければ null */
  async syncKeyForEdit(id: string, userId: string): Promise<{ version: number; secret: string } | null> {
    await run(
      `INSERT INTO deck_sync_key (deck_id, version, secret, created_at)
         SELECT d.id, 1, lower(hex(randomblob(32))), ? FROM deck d
          WHERE d.id = ? AND d.team_entry_id IS NOT NULL AND ${deckEditableSql("d")}
       ON CONFLICT (deck_id) DO NOTHING`,
      Date.now(),
      id,
      ...editableArgs(userId),
    );
    return one<{ version: number; secret: string }>(
      `SELECT k.version, k.secret FROM deck d JOIN deck_sync_key k ON k.deck_id = d.id
        WHERE d.id = ? AND d.team_entry_id IS NOT NULL AND ${deckEditableSql("d")}`,
      id,
      ...editableArgs(userId),
    );
  },

  /** OG 画像を上げたことを記録する（編集できる人だけ。判定と書き込みは同じ文）。
   * slide は作ったときの1枚目（deckOgSlideKey）。版は時刻で、URL の ?v= に使う */
  async setOgImage(id: string, userId: string, version: number, slide: string): Promise<boolean> {
    return (await runCount(
      `UPDATE deck SET og_image_version = ?, og_image_slide = ? WHERE id = ? AND ${deckEditableSql("deck")}`,
      version,
      slide,
      id,
      ...editableArgs(userId),
    )) > 0;
  },

  /** 保存の応答に添える今の世代（§4.4）。鍵がまだ無ければ null */
  async syncVersion(id: string): Promise<number | null> {
    return (await one<{ version: number }>("SELECT version FROM deck_sync_key WHERE deck_id = ?", id))?.version ?? null;
  },

  /** 個人のデッキの一覧（チームのスライドは listTeamDecks）。
   * 退会の完全削除で消える＝R2 の画像も消してよいデッキと同じ集合 (purgeDeleted.ts) */
  async listByOwner(ownerId: string): Promise<DeckSummary[]> {
    const rows = await many<DeckRow & { shown: number; views: number }>(
      `SELECT d.*, ${deckShownOnProfileSql("d", "d.owner_id")} AS shown, ${deckViewsSql("d")} AS views
         FROM deck d WHERE d.owner_id = ? AND d.team_entry_id IS NULL ORDER BY d.updated_at DESC`,
      ownerId,
    );
    return rows.map((r) => {
      const c = parseContent(r.content);
      return {
        id: r.id,
        slug: r.slug,
        title: r.title,
        slideCount: c.slides.length,
        updatedAt: r.updated_at,
        profileShown: r.shown === 1,
        views: r.views,
      };
    });
  },

  async create(input: CreateDeckInput, ownerId: string): Promise<Deck> {
    const id = crypto.randomUUID();
    let slug = genSlug();
    while (await this.findBySlug(slug)) slug = genSlug();
    const now = Date.now();
    const content: DeckContent = {
      slides: [{ id: crypto.randomUUID(), background: "#ffffff", elements: [] }],
    };
    await run(
      `INSERT INTO deck (id, slug, owner_id, title, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      slug,
      ownerId,
      input.title ?? "",
      JSON.stringify(content),
      now,
      now,
    );
    return (await this.findById(id))!;
  },

  /** 自分がメンバーのチームのスライド。一覧の「チーム: ○○」。イベントが終わったものは ended（見るだけ） */
  async listTeamDecks(userId: string): Promise<DeckSummary[]> {
    const rows = await many<DeckRow & { entry_id: string; team_name: string; event_id: string; event_title: string; open: number; shown: number; views: number }>(
      `SELECT d.*, en.id AS entry_id, en.name AS team_name, e.id AS event_id, e.title AS event_title,
              (e.scheduling = 1 OR e.ends_at >= ?) AS open,
              ${deckShownOnProfileSql("d", "u.id")} AS shown, ${deckViewsSql("d")} AS views
         FROM deck d
         JOIN entry en ON en.id = d.team_entry_id AND en.kind = 'team'
         JOIN event e ON e.id = en.event_id AND e.contest_mode = 1 AND e.participation_type = 'team'
         JOIN entry_member em ON em.entry_id = en.id AND em.user_id = ?
         JOIN user u ON u.id = em.user_id AND u.deleted_at IS NULL
        WHERE ${eventViewSql("e", "u.id", "?")}
        ORDER BY d.updated_at DESC`,
      Date.now(),
      userId,
      adminIds(),
    );
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      slideCount: parseContent(r.content).slides.length,
      updatedAt: r.updated_at,
      team: { entryId: r.entry_id, name: r.team_name, eventId: r.event_id, eventTitle: r.event_title, ended: r.open !== 1 },
      profileShown: r.shown === 1,
      views: r.views,
    }));
  },

  /** 編集できる人の保存。`baseRevision` を添えると、その版のときだけ書く（ほかの人の保存を
   * 黙って上書きしない）。判定と書き込みは同じ UPDATE の中 */
  async updateAsEditor(
    id: string,
    userId: string,
    input: UpdateDeckInput,
  ): Promise<Exclude<DeckEditLookup, { status: "ok" }> | { status: "ok"; deck: Deck } | { status: "conflict"; deck: Deck }> {
    const base = input.baseRevision ?? null;
    const changed = await runCount(
      `UPDATE deck SET title = COALESCE(?, title), content = COALESCE(?, content), updated_at = ?,
              revision = revision + 1, last_saved_by = ?
        WHERE id = ? AND ${deckEditableSql("deck")} AND (? IS NULL OR revision = ?)`,
      input.title ?? null,
      input.content ? JSON.stringify(input.content) : null,
      Date.now(),
      userId,
      id,
      ...editableArgs(userId),
      base,
      base,
    );
    const after = await this.findForEdit(id, userId);
    if (after.status !== "ok") return after;
    return changed ? { status: "ok", deck: after.deck } : { status: "conflict", deck: after.deck };
  },

  /** 「AIの変更を取り消す」（docs/agent-deck-token.md §4c）。AI の最初の書き込みの直前の中身（deck_ai_backup）に戻す。
   * 編集できる人だけ・AI が書いている間は不可（deckEditableSql）。戻したら控えは消す。
   * 版を進めるので、ほかの画面の古い中身での保存は 409 になる */
  async undoAi(id: string, userId: string): Promise<Exclude<DeckEditLookup, { status: "ok" }> | { status: "ok"; deck: Deck } | { status: "no_backup" }> {
    const backup = await one<{ token_id: string }>("SELECT token_id FROM deck_ai_backup WHERE deck_id = ?", id);
    const now = Date.now();
    const [restored] = await batch([
      {
        sql: `UPDATE deck SET title = (SELECT title FROM deck_ai_backup WHERE deck_id = deck.id AND token_id = ?),
                content = (SELECT content FROM deck_ai_backup WHERE deck_id = deck.id AND token_id = ?),
                updated_at = ?, revision = revision + 1, last_saved_by = ?
              WHERE id = ? AND ${deckEditableSql("deck")}
                AND EXISTS (SELECT 1 FROM deck_ai_backup WHERE deck_id = deck.id AND token_id = ?)`,
        args: [backup?.token_id ?? "", backup?.token_id ?? "", now, userId, id, ...editableArgs(userId), backup?.token_id ?? ""],
      },
      // 戻せたときだけ控えを消す（同じ batch。戻した書き込みの時刻と保存した人で見分ける）
      {
        sql: `DELETE FROM deck_ai_backup WHERE deck_id = ? AND token_id = ?
                AND EXISTS (SELECT 1 FROM deck WHERE id = ? AND updated_at = ? AND last_saved_by = ?)`,
        args: [id, backup?.token_id ?? "", id, now, userId],
      },
    ]);
    const after = await this.findForEdit(id, userId);
    if (after.status !== "ok") return after;
    return restored ? after : { status: "no_backup" };
  },

  /** 個人のデッキを持ち主が消す。チームのスライドはここでは消せない（メンバー1人がチームの作業を消さない） */
  async deletePersonal(id: string, ownerId: string): Promise<boolean> {
    return (await runCount("DELETE FROM deck WHERE id = ? AND owner_id = ? AND team_entry_id IS NULL", id, ownerId)) > 0;
  },

  async delete(id: string): Promise<void> {
    await run("DELETE FROM deck WHERE id = ?", id);
  },
};
