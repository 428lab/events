import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { addAppOperatorInput } from "@eventer/shared";
import type { AddAppOperatorInput, AppOperatorCandidatesPayload, AppOperatorsPayload } from "@eventer/shared";
import type { AppEnv } from "../types.js";
import { requireAuth } from "../auth/session.js";
import { isAppAdmin, isConfigAdmin } from "../auth/admin.js";
import { valid, zValidator } from "../lib/validator.js";
import { usersRepo } from "../db/repositories/users.js";
import { appOperatorsRepo } from "../db/repositories/appOperators.js";
import { recordAudit } from "../db/repositories/auditLogs.js";

/** アプリの運用者（管理者）の一覧・追加・削除（app admin のみ。docs/app-operators.md） */
const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await isAppAdmin(c.get("user")))) return c.json({ error: "forbidden" }, 403);
  await next();
};

/** 書き込みは同じオリジンからだけ（他サイトから管理者を増やさせない） */
const requireSameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== "GET" && c.req.header("Origin") !== new URL(c.req.url).origin) {
    return c.json({ error: "forbidden_origin" }, 403);
  }
  await next();
};

export const adminOperatorRoutes = new Hono<AppEnv>();
adminOperatorRoutes.use("*", requireAuth, requireAdmin, requireSameOrigin);

adminOperatorRoutes.get("/", async (c) => {
  const payload: AppOperatorsPayload = { operators: await appOperatorsRepo.list() };
  return c.json(payload);
});

/** 追加の候補（インクリメンタル検索）。管理者だけ（上の requireAdmin）。q が空なら空 */
adminOperatorRoutes.get("/candidates", async (c) => {
  const q = (c.req.query("q") ?? "").slice(0, 64);
  const payload: AppOperatorCandidatesPayload = { candidates: await appOperatorsRepo.candidates(q) };
  return c.json(payload);
});

adminOperatorRoutes.post("/", zValidator("json", addAppOperatorInput), async (c) => {
  const { username } = valid<AddAppOperatorInput>(c, "json");
  // 退会申請中（猶予期間）のユーザーは findByUsername が引かない
  const target = await usersRepo.findByUsername(username);
  if (!target) return c.json({ error: "user_not_found" }, 404);
  const me = c.get("user");
  if (!(await appOperatorsRepo.add(target.id, me.id))) {
    return c.json({ error: "already_operator" }, 409);
  }
  await recordAudit({
    action: "app_operator_add",
    actor: { id: me.id, handle: me.username },
    target: { id: target.id, handle: target.username },
  });
  const payload: AppOperatorsPayload = { operators: await appOperatorsRepo.list() };
  return c.json(payload, 201);
});

adminOperatorRoutes.delete("/:userId", async (c) => {
  const userId = c.req.param("userId");
  const target = await usersRepo.findByIdIncludingDeleted(userId);
  if (!target) return c.json({ error: "not_found" }, 404);
  // 設定ファイルの管理者は画面から外せない（最初の管理者がいなくならないように）
  if (isConfigAdmin(target)) return c.json({ error: "config_admin" }, 400);
  if (!(await appOperatorsRepo.remove(userId))) {
    // 運用者でない、または最後の管理者
    const listed = (await appOperatorsRepo.list()).some((o) => o.user.id === userId);
    return listed ? c.json({ error: "last_admin" }, 409) : c.json({ error: "not_found" }, 404);
  }
  const me = c.get("user");
  await recordAudit({
    action: "app_operator_remove",
    actor: { id: me.id, handle: me.username },
    target: { id: target.id, handle: target.username },
  });
  const payload: AppOperatorsPayload = { operators: await appOperatorsRepo.list() };
  return c.json(payload);
});
