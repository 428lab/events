import { activeManagerSql, adminIds } from "./eventAccessInvites.js";
import { publicItemWhere } from "./eventSchedule.js";
import { eventWrite, type EventWriter } from "./eventWriteGuard.js";
import { many, run } from "../client.js";

/**
 * 参加者が各自出す発表資料（docs/talk-materials.md）。
 *
 * 書き込みの資格（参加確定のメンバーか運営）はイベントの書き込みの門（eventWrite の "member"）が
 * 同じ batch で確かめる。行ごとの「自分のものか・運営か」は各 UPDATE / DELETE の WHERE に書く
 * （判定から書き込みまでの間に資格が変わっても通さない）。
 */

interface Row {
  id: string;
  title: string;
  url: string;
  og_image: string;
  deck_id: string | null;
  deck_og: number | null;
  user_id: string;
  username: string;
  global_name: string | null;
  avatar_url: string | null;
  item_id: string | null;
  item_title: string | null;
}

export interface TalkMaterialRow {
  id: string;
  title: string;
  url: string;
  /** URL 先の og:image（events lab のスライドは空。サムネは deck から作る） */
  ogImage: string;
  /** 自分の events lab のスライドを選んだとき、そのスライドと OG 画像の版（いまの版を毎回引く） */
  deck: { id: string; ogImageVersion: number | null } | null;
  poster: { id: string; username: string; name: string; avatarUrl: string | null };
  scheduleItem: { id: string; title: string } | null;
}

/** この行を直せるのは出した本人か、いまも運営の人だけ */
const ownerOrManager = `(user_id = ? OR EXISTS (SELECT 1 FROM event e WHERE e.id = event_talk_material.event_id AND ${activeManagerSql("e", "?")}))`;

export const talkMaterialsRepo = {
  /** 一覧。退会申請中・退会した人の資料は出さない。コマは参加者に見せるものだけ名前を添える */
  async listByEvent(eventId: string): Promise<TalkMaterialRow[]> {
    const rows = await many<Row>(
      `SELECT m.id, m.title, m.url, m.og_image, d.id AS deck_id, d.og_image_version AS deck_og, u.id AS user_id, u.username, u.global_name, u.avatar_url,
          s.id AS item_id, s.title AS item_title
        FROM event_talk_material m
        JOIN user u ON u.id = m.user_id AND u.deleted_at IS NULL
        LEFT JOIN deck d ON d.id = m.deck_id
        LEFT JOIN event_schedule_item s ON s.id = m.schedule_item_id AND ${publicItemWhere("s")}
       WHERE m.event_id = ?
       ORDER BY m.created_at ASC`,
      eventId,
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      url: r.url,
      ogImage: r.og_image,
      deck: r.deck_id ? { id: r.deck_id, ogImageVersion: r.deck_og } : null,
      poster: { id: r.user_id, username: r.username, name: r.global_name ?? r.username, avatarUrl: r.avatar_url },
      scheduleItem: r.item_id ? { id: r.item_id, title: r.item_title ?? "" } : null,
    }));
  },

  async create(
    input: { id: string; eventId: string; title: string; url: string; deckId: string | null },
    writer: EventWriter,
  ): Promise<void> {
    const now = Date.now();
    await eventWrite(writer, [{
      sql: `INSERT INTO event_talk_material (id, event_id, user_id, title, url, deck_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [input.id, input.eventId, writer.actorId, input.title, input.url, input.deckId, now, now],
    }]);
  },

  /** 直す（本人か運営）。URL が変わったらサムネを取り直す（og_url を空にする） */
  async update(
    id: string,
    input: { title: string; url: string; deckId: string | null },
    writer: EventWriter,
  ): Promise<boolean> {
    const [changed] = await eventWrite(writer, [{
      sql: `UPDATE event_talk_material SET title = ?, url = ?, deck_id = ?,
          og_image = CASE WHEN url = ? THEN og_image ELSE '' END,
          og_url = CASE WHEN url = ? THEN og_url ELSE '' END,
          updated_at = ?
        WHERE id = ? AND event_id = ? AND ${ownerOrManager}`,
      args: [input.title, input.url, input.deckId, input.url, input.url,
        Date.now(), id, writer.eventId, writer.actorId, writer.actorId, adminIds()],
    }]);
    return (changed ?? 0) > 0;
  },

  async remove(id: string, writer: EventWriter): Promise<boolean> {
    const [changed] = await eventWrite(writer, [{
      sql: `DELETE FROM event_talk_material WHERE id = ? AND event_id = ? AND ${ownerOrManager}`,
      args: [id, writer.eventId, writer.actorId, writer.actorId, adminIds()],
    }]);
    return (changed ?? 0) > 0;
  },

  /**
   * 運営がタイムテーブルのコマに付ける（null で外す）。付けるときは同じ batch で、
   * そのコマの資料 URL が空ならこの資料の URL を入れ、登壇者が紐付いていなければ出した人を登壇者にする
   * （以後、その人はコマの登壇者として資料を直せる）。埋まっているものは上書きしない。
   * 付けられるのは参加者に見せるコマだけ。返り値は資料の行を書き換えたか。
   */
  async attach(id: string, scheduleItemId: string | null, writer: EventWriter): Promise<boolean> {
    const manager = `EXISTS (SELECT 1 FROM event e WHERE e.id = ? AND ${activeManagerSql("e", "?")})`;
    const managerArgs = [writer.eventId, writer.actorId, adminIds()];
    if (scheduleItemId === null) {
      const [changed] = await eventWrite(writer, [{
        sql: `UPDATE event_talk_material SET schedule_item_id = NULL, updated_at = ?
          WHERE id = ? AND event_id = ? AND ${manager}`,
        args: [Date.now(), id, writer.eventId, ...managerArgs],
      }]);
      return (changed ?? 0) > 0;
    }
    const item = `SELECT 1 FROM event_schedule_item s WHERE s.id = ? AND s.event_id = ? AND ${publicItemWhere("s")}`;
    const material = `SELECT m.url, m.user_id FROM event_talk_material m WHERE m.id = ? AND m.event_id = ?`;
    const [changed] = await eventWrite(writer, [
      {
        sql: `UPDATE event_talk_material SET schedule_item_id = ?, updated_at = ?
          WHERE id = ? AND event_id = ? AND ${manager} AND EXISTS (${item})`,
        args: [scheduleItemId, Date.now(), id, writer.eventId, ...managerArgs, scheduleItemId, writer.eventId],
      },
      {
        // 資料 URL が空のコマだけ埋める（OG は次の取得で取り直す）
        sql: `UPDATE event_schedule_item SET material_url = (SELECT url FROM (${material})), material_og_image = '', material_og_url = ''
          WHERE id = ? AND event_id = ? AND material_url = '' AND ${publicItemWhere("event_schedule_item")}
            AND EXISTS (SELECT 1 FROM event_talk_material t WHERE t.id = ? AND t.schedule_item_id = event_schedule_item.id)`,
        args: [id, writer.eventId, scheduleItemId, writer.eventId, id],
      },
      {
        // 登壇者が紐付いていないコマだけ、出した人を登壇者にする（フリーテキストの名前は空にする）
        sql: `UPDATE event_schedule_item SET speaker_user_id = (SELECT user_id FROM (${material})), speaker_name = ''
          WHERE id = ? AND event_id = ? AND speaker_user_id IS NULL AND ${publicItemWhere("event_schedule_item")}
            AND EXISTS (SELECT 1 FROM event_talk_material t WHERE t.id = ? AND t.schedule_item_id = event_schedule_item.id)`,
        args: [id, writer.eventId, scheduleItemId, writer.eventId, id],
      },
    ]);
    return (changed ?? 0) > 0;
  },

  /** OG サムネがまだの行（URL が変わった行を含む）。events lab のスライドは OG を直接持つので対象外 */
  async listNeedingOgRefresh(eventId: string, limit: number): Promise<Array<{ id: string; url: string }>> {
    return many<{ id: string; url: string }>(
      `SELECT id, url FROM event_talk_material WHERE event_id = ? AND deck_id IS NULL AND og_url <> url LIMIT ?`,
      eventId,
      limit,
    );
  },

  async setOgMeta(id: string, image: string, url: string): Promise<void> {
    await run(`UPDATE event_talk_material SET og_image = ?, og_url = ? WHERE id = ? AND url = ?`, image, url, id, url);
  },
};
