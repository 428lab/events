import { useState } from "react";
import { Alert, Avatar, Box, Button, Card, CardContent, Chip, Stack, TextField, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { AppOperator } from "@eventer/shared";
import { ApiError } from "../api/client.js";
import { useAddAppOperator, useAppOperators, useRemoveAppOperator } from "../api/adminSettingsHooks.js";
import { formatDateTime } from "../lib/format.js";
import { messageKey, type MessageKey } from "../lib/messageKey.js";

/** サーバーの error を、この画面の文言へ */
function errorKey(err: unknown): MessageKey {
  const code = err instanceof ApiError ? (err.body as { error?: string } | null)?.error : undefined;
  switch (code) {
    case "user_not_found":
      return messageKey("adminSettings.operatorsErrorNotFound");
    case "already_operator":
      return messageKey("adminSettings.operatorsErrorAlready");
    case "last_admin":
      return messageKey("adminSettings.operatorsErrorLast");
    case "config_admin":
      return messageKey("adminSettings.operatorsErrorConfig");
    default:
      return messageKey("adminSettings.operatorsErrorGeneric");
  }
}

/**
 * アプリの運用者（管理者）を管理画面から増やす（docs/app-operators.md）。
 * 設定ファイルの運用者は外すボタンを出さない（サーバーも 400 で弾く）。最後の1人もサーバーが 409 で弾く
 */
export function AppOperatorsCard() {
  const { t } = useTranslation();
  const { data } = useAppOperators(true);
  const addOp = useAddAppOperator();
  const removeOp = useRemoveAppOperator();
  const [username, setUsername] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const submit = () => {
    const handle = username.trim().replace(/^@/, "");
    if (!handle) return;
    setError(null);
    setNotice(null);
    addOp.mutate(handle, {
      onSuccess: (res) => {
        const added = res.operators.find((o) => o.user.username.toLowerCase() === handle.toLowerCase());
        setNotice(messageKey("adminSettings.operatorsAdded", { name: added?.user.name ?? handle }));
        setUsername("");
      },
      onError: (err) => setError(errorKey(err)),
    });
  };

  const removeOne = (op: AppOperator) => {
    if (!window.confirm(t("adminSettings.operatorsRemoveConfirm", { name: op.user.name }))) return;
    setError(null);
    setNotice(null);
    removeOp.mutate(op.user.id, { onError: (err) => setError(errorKey(err)) });
  };

  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="h6" gutterBottom>
          {t("adminSettings.operatorsTitle")}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t("adminSettings.operatorsHelp")}
        </Typography>
        {!data ? (
          <Typography>{t("adminSettings.operatorsLoading")}</Typography>
        ) : (
          <Stack spacing={1} sx={{ mb: 2 }} data-testid="app-operators">
            {data.operators.map((op) => (
              <Stack key={op.user.id} direction="row" spacing={1.5} alignItems="center">
                <Avatar src={op.user.avatarUrl ?? undefined} sx={{ width: 32, height: 32 }}>
                  {op.user.name.charAt(0)}
                </Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" noWrap>
                    {op.user.name}{" "}
                    <Typography component="span" variant="caption" color="text.secondary">
                      @{op.user.username}
                    </Typography>
                  </Typography>
                  {op.source === "added" && op.createdAt !== null && (
                    <Typography variant="caption" color="text.secondary">
                      {op.addedBy
                        ? t("adminSettings.operatorsAddedBy", { name: op.addedBy.name, date: formatDateTime(op.createdAt) })
                        : t("adminSettings.operatorsAddedAt", { date: formatDateTime(op.createdAt) })}
                    </Typography>
                  )}
                </Box>
                <Chip
                  size="small"
                  label={t(op.source === "config" ? "adminSettings.operatorsSourceConfig" : "adminSettings.operatorsSourceAdded")}
                  color={op.source === "config" ? "default" : "secondary"}
                />
                {op.source === "added" && (
                  <Button size="small" color="error" disabled={removeOp.isPending} onClick={() => removeOne(op)}>
                    {t("adminSettings.operatorsRemove")}
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>
            {t(error.key, error.params)}
          </Alert>
        )}
        {notice && (
          <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setNotice(null)}>
            {t(notice.key, notice.params)}
          </Alert>
        )}
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
          <TextField
            size="small"
            label={t("adminSettings.operatorsUsernameLabel")}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            sx={{ flex: 1 }}
          />
          <Button variant="contained" size="small" disabled={addOp.isPending || !username.trim()} onClick={submit}>
            {t("adminSettings.operatorsAdd")}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
