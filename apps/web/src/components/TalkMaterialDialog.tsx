import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { TALK_MATERIAL_TITLE_MAX, TALK_MATERIAL_URL_MAX, type TalkMaterial } from "@eventer/shared";
import { useMyDecks } from "../api/deckHooks.js";
import { useTalkMaterialMutations } from "../api/talkMaterialHooks.js";

/** 発表資料を出す・直す（docs/talk-materials.md）。資料は自分の events lab のスライドを選ぶか、URL を貼る */
export function TalkMaterialDialog({
  eventId,
  editing,
  onClose,
}: {
  eventId: string;
  /** 直すときの元の資料。null なら新しく出す */
  editing: TalkMaterial | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data: decks } = useMyDecks();
  const { save } = useTalkMaterialMutations(eventId);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [mode, setMode] = useState<"deck" | "url">(editing && !/\/d\/[^/]+$/.test(editing.url) ? "url" : "deck");
  const [deckSlug, setDeckSlug] = useState<string | null>(editing?.url.match(/\/d\/([^/?#]+)$/)?.[1] ?? null);
  const [url, setUrl] = useState(editing?.url ?? "");

  const trimmedUrl = url.trim();
  const urlInvalid = trimmedUrl !== "" && !/^https:\/\//.test(trimmedUrl);
  const ready =
    title.trim() !== "" && (mode === "deck" ? Boolean(deckSlug) : trimmedUrl !== "" && !urlInvalid);

  const submit = () =>
    save.mutate(
      {
        id: editing?.id ?? null,
        input: mode === "deck" ? { title: title.trim(), deckSlug: deckSlug! } : { title: title.trim(), url: trimmedUrl },
      },
      { onSuccess: onClose },
    );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t(editing ? "talkMaterials.editTitle" : "talkMaterials.postTitle")}</DialogTitle>
      <DialogContent>
        <TextField
          label={t("talkMaterials.titleLabel")}
          placeholder={t("talkMaterials.titlePlaceholder")}
          size="small"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          inputProps={{ maxLength: TALK_MATERIAL_TITLE_MAX }}
          fullWidth
          autoFocus
          sx={{ mt: 1, mb: 1.5 }}
        />
        <ToggleButtonGroup
          size="small"
          exclusive
          value={mode}
          onChange={(_, v) => v && setMode(v)}
          sx={{ mb: 1.5 }}
        >
          <ToggleButton value="deck">{t("talkMaterials.fromDecks")}</ToggleButton>
          <ToggleButton value="url">{t("talkMaterials.fromUrl")}</ToggleButton>
        </ToggleButtonGroup>
        {mode === "deck" ? (
          decks && decks.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t("talkMaterials.noDecks")}
            </Typography>
          ) : (
            <Box role="radiogroup" sx={{ display: "grid", gap: 1, maxHeight: 280, overflowY: "auto" }}>
              {(decks ?? []).map((d) => {
                const selected = d.slug === deckSlug;
                return (
                  <Card
                    key={d.id}
                    variant="outlined"
                    sx={{ borderWidth: 2, borderColor: selected ? "primary.main" : "divider", flexShrink: 0 }}
                  >
                    <CardActionArea role="radio" aria-checked={selected} onClick={() => setDeckSlug(d.slug)} sx={{ p: 1.25 }}>
                      <Typography fontWeight={700} noWrap>
                        {d.title || t("studio.untitledDeck")}
                      </Typography>
                    </CardActionArea>
                  </Card>
                );
              })}
            </Box>
          )
        ) : (
          <TextField
            label={t("talkMaterials.urlLabel")}
            size="small"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            error={urlInvalid}
            helperText={urlInvalid ? t("talkMaterials.urlInvalid") : t("talkMaterials.urlHelp")}
            inputProps={{ maxLength: TALK_MATERIAL_URL_MAX }}
            fullWidth
          />
        )}
        {save.isError && (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {t("talkMaterials.saveError")}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={onClose} disabled={save.isPending}>
          {t("common.cancel")}
        </Button>
        <Button size="small" variant="contained" onClick={submit} disabled={!ready || save.isPending}>
          {t(editing ? "common.save" : "talkMaterials.submit")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
