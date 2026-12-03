import { appAdminSql } from "../../auth/admin.js";
import { SURVEY_PRESET_QUESTIONS, SURVEY_PRESETS } from "@eventer/shared";
import type {
  SaveSurveyQuestionItem,
  SurveyPhase,
  SurveyPreset,
  SurveyQuestion,
} from "@eventer/shared";
import { eventViewSql } from "../../auth/eventAccess.js";
import { activeManagerSql, accessOperationGuard, adminIds } from "./eventAccessInvites.js";
import { batch, many, one, run } from "../client.js";

interface QuestionRow {
  id: string;
  event_id: string;
  phase: string;
  question: string;
  qtype: string;
  options: string;
  required: number;
  sort_order: number;
  preset: string | null;
}

/** 保存1問ぶんを列の値にそろえる。プリセットは文言・形式・必須を固定値で上書きする */
function normalizeItem(item: SaveSurveyQuestionItem) {
  if ("preset" in item) return { id: item.id, preset: item.preset, ...SURVEY_PRESET_QUESTIONS[item.preset] };
  return { ...item, preset: null as SurveyPreset | null };
}

function toQuestion(row: QuestionRow): SurveyQuestion {
  let options: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.options);
    if (Array.isArray(parsed)) {
      options = parsed.filter((v): v is string => typeof v === "string");
    }
  } catch {
    // 壊れた JSON は選択肢なし扱い
  }
  return {
    id: row.id,
    eventId: row.event_id,
    phase: row.phase as SurveyQuestion["phase"],
    question: row.question,
    qtype: row.qtype as SurveyQuestion["qtype"],
    options,
    required: Boolean(row.required),
    sortOrder: row.sort_order,
    preset: (SURVEY_PRESETS as readonly string[]).includes(row.preset ?? "")
      ? (row.preset as SurveyPreset)
      : null,
  };
}

/** スタッフ閲覧用の回答行（ユーザー情報＋参加状態つき） */
export interface SurveyAnswerRow {
  userId: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  /** event_member.status。未参加（回答のみ）は null */
  memberStatus: string | null;
  questionId: string;
  value: string;
  updatedAt: number;
}

export const eventSurveyRepo = {
  /** 質問一覧（sort_order 順） */
  async listQuestions(
    eventId: string,
    phase: SurveyPhase,
  ): Promise<SurveyQuestion[]> {
    const rows = await many<QuestionRow>(
      `SELECT id, event_id, phase, question, qtype, options, required, sort_order, preset
        FROM event_survey_question
        WHERE event_id = ? AND phase = ? ORDER BY sort_order ASC`,
      eventId,
      phase,
    );
    return rows.map(toQuestion);
  },

  /** 質問の一括保存。id 一致の既存行は UPDATE（回答を保持）、
   * 入力に無い既存行は DELETE（回答は FK CASCADE で削除）、id 無しは INSERT。
   * 通常の質問とプリセットは id が一致しても入れ替えない（別の質問として作り直す）。 */
  async replaceQuestions(
    eventId: string,
    phase: SurveyPhase,
    input: SaveSurveyQuestionItem[],
    actorId: string,
  ): Promise<SurveyQuestion[] | null> {
    const now = Date.now();
    const existing = await this.listQuestions(eventId, phase);
    const existingById = new Map(existing.map((q) => [q.id, q]));
    const items = input.map(normalizeItem).map((it) =>
      it.id && existingById.get(it.id)?.preset !== it.preset ? { ...it, id: undefined } : it);
    const existingIds = new Set(existing.map((q) => q.id));
    // 他イベントの id を差し込まれても既存一致しない限り新規 INSERT になる
    const keptIds = items
      .map((it) => it.id)
      .filter((id): id is string => Boolean(id && existingIds.has(id)));
    const token = crypto.randomUUID(), guard = [eventId, token];
    const [changed] = await batch([
      { sql: `UPDATE event AS e SET access_operation_token=?,access_revision=access_revision+1 WHERE e.id=? AND ${activeManagerSql("e", "?")}`, args: [token, eventId, actorId, adminIds()] },
      {
        sql: `DELETE FROM event_survey_question
          WHERE event_id = ? AND phase = ?${
            keptIds.length > 0
              ? ` AND id NOT IN (${keptIds.map(() => "?").join(",")})`
              : ""
          } AND ${accessOperationGuard}`,
        args: [eventId, phase, ...keptIds, ...guard],
      },
      // qtype が変わった既存質問の回答は破棄（旧型式の値が「必須回答済み」扱いになるのを防ぐ）
      ...items
        .filter(
          (it) =>
            it.id &&
            existingIds.has(it.id) &&
            existingById.get(it.id)?.qtype !== it.qtype,
        )
        .map((it) => ({
          sql: `DELETE FROM event_survey_answer WHERE question_id = ? AND ${accessOperationGuard}`,
          args: [it.id as string, ...guard],
        })),
      ...items.map((it, i) => {
        const options = JSON.stringify(it.options);
        const required = it.required ? 1 : 0;
        if (it.id && existingIds.has(it.id)) {
          return {
            sql: `UPDATE event_survey_question
              SET question = ?, qtype = ?, options = ?, required = ?, sort_order = ?
              WHERE id = ? AND event_id = ? AND ${accessOperationGuard}`,
            args: [it.question, it.qtype, options, required, i, it.id, eventId, ...guard],
          };
        }
        return {
          sql: `INSERT INTO event_survey_question
            (id, event_id, phase, question, qtype, options, required, sort_order, created_at, preset)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${accessOperationGuard}`,
          args: [
            crypto.randomUUID(),
            eventId,
            phase,
            it.question,
            it.qtype,
            options,
            required,
            i,
            now,
            it.preset,
            ...guard,
          ],
        };
      }),
      { sql: "UPDATE event SET access_operation_token=NULL WHERE id=? AND access_operation_token=?", args: guard },
    ]);
    if (!changed) return null;
    return this.listQuestions(eventId, phase);
  },

  /** 自分の回答一覧 */
  async myAnswers(
    eventId: string,
    userId: string,
  ): Promise<Array<{ questionId: string; value: string }>> {
    const rows = await many<{ question_id: string; value: string }>(
      "SELECT question_id, value FROM event_survey_answer WHERE event_id = ? AND user_id = ?",
      eventId,
      userId,
    );
    return rows.map((r) => ({ questionId: r.question_id, value: r.value }));
  },

  /** 回答の一括 upsert（同一質問への再回答は上書き） */
  async upsertAnswers(
    eventId: string,
    userId: string,
    answers: Array<{ questionId: string; value: string }>,
  ): Promise<boolean> {
    if (answers.length === 0) return true;
    const now = Date.now(), questionIds = JSON.stringify(answers.map(a => a.questionId));
    const changes = await batch(
      answers.map((a) => ({
        sql: `INSERT INTO event_survey_answer
          (id, question_id, event_id, user_id, value, updated_at)
          SELECT ?, ?, e.id, u.id, ?, ? FROM event e
          JOIN user u ON u.id = ? AND u.deleted_at IS NULL
          WHERE e.id = ? AND ${eventViewSql("e", "u.id", "?")}
            AND (e.status = 'published' OR ${appAdminSql("u", "?")}
              OR EXISTS (SELECT 1 FROM event_member m WHERE m.event_id = e.id
                AND m.user_id = u.id AND m.status <> 'canceled'))
            AND NOT EXISTS (SELECT 1 FROM json_each(?) requested WHERE NOT EXISTS (
              SELECT 1 FROM event_survey_question q WHERE q.id = requested.value AND q.event_id = e.id AND q.phase = 'pre'))
          ON CONFLICT(question_id, user_id)
          DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        args: [crypto.randomUUID(), a.questionId, a.value, now, userId, eventId, adminIds(), adminIds(), questionIds],
      })),
    );
    return changes.every(n => n > 0);
  },

  /** 必須の質問すべてに空でない回答があるか（参加登録のブロック判定 #152） */
  async hasAnsweredRequired(
    eventId: string,
    userId: string,
    phase: SurveyPhase,
  ): Promise<boolean> {
    const row = await one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM event_survey_question q
        LEFT JOIN event_survey_answer a
          ON a.question_id = q.id AND a.user_id = ?
        WHERE q.event_id = ? AND q.phase = ? AND q.required = 1
          AND (a.value IS NULL OR a.value = '' OR a.value = '[]')`,
      userId,
      eventId,
      phase,
    );
    return (row?.c ?? 0) === 0;
  },

  /** 名札の No photo マーク用: プリセットに no_photo と答えた参加確定メンバーの id */
  async noPhotoMemberIds(eventId: string): Promise<Set<string>> {
    const rows = await many<{ user_id: string }>(
      `SELECT a.user_id FROM event_survey_answer a
        JOIN event_survey_question q ON q.id = a.question_id
        WHERE q.event_id = ? AND q.preset = 'no_photo' AND a.value = 'no_photo'`,
      eventId,
    );
    return new Set(rows.map((r) => r.user_id));
  },

  /** 本人の回答を削除（参加解除時のPII最小化） */
  async deleteAnswersForUser(eventId: string, userId: string): Promise<void> {
    await run(
      "DELETE FROM event_survey_answer WHERE event_id = ? AND user_id = ?",
      eventId,
      userId,
    );
  },

  /** スタッフ閲覧用: フェーズ内の全回答（ユーザー情報・参加状態つき）。
   * 参加していない人の回答も含む（回答後に参加しなかったケース）。 */
  async answersFor(
    eventId: string,
    phase: SurveyPhase,
  ): Promise<SurveyAnswerRow[]> {
    const rows = await many<{
      user_id: string;
      username: string;
      global_name: string | null;
      avatar_url: string | null;
      member_status: string | null;
      question_id: string;
      value: string;
      updated_at: number;
    }>(
      `SELECT a.user_id, u.username, u.global_name, u.avatar_url,
        m.status AS member_status, a.question_id, a.value, a.updated_at
        FROM event_survey_answer a
        JOIN event_survey_question q ON q.id = a.question_id
        JOIN user u ON u.id = a.user_id AND u.deleted_at IS NULL
        LEFT JOIN event_member m ON m.event_id = a.event_id AND m.user_id = a.user_id
        WHERE a.event_id = ? AND q.phase = ?
        ORDER BY u.username ASC, q.sort_order ASC`,
      eventId,
      phase,
    );
    return rows.map((r) => ({
      userId: r.user_id,
      username: r.username,
      globalName: r.global_name,
      avatarUrl: r.avatar_url,
      memberStatus: r.member_status,
      questionId: r.question_id,
      value: r.value,
      updatedAt: r.updated_at,
    }));
  },
};
