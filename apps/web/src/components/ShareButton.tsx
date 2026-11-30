import { useState } from "react";
import { Button, IconButton, Snackbar, Tooltip } from "@mui/material";
import ShareIcon from "@mui/icons-material/Share";
import { useTranslation } from "react-i18next";

/** 短いシェアURLをワンタップでクリップボードにコピー（共有シートは使わない）。
 * prefix: "e"=イベント(/e/:slug) / "r"=たまご(/r/:slug)。
 * url を直接渡すとそのURLをコピーする（プロフィール・スライド等の任意ページ用）。
 * label を渡すと、アイコンだけでなく文字のボタンにする（スライドの編集画面など、見つけやすくしたい所） */
export function ShareButton({
  slug = "",
  title: _title,
  prefix = "e",
  url: urlProp,
  label,
}: {
  slug?: string;
  title: string;
  prefix?: "e" | "r";
  url?: string;
  label?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  if (!slug && !urlProp) return null;
  const url = urlProp ?? `${window.location.origin}/${prefix}/${slug}`;

  const share = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt(t("common.sharePrompt"), url);
    }
  };

  return (
    <>
      {label ? (
        <Button size="small" variant="outlined" startIcon={<ShareIcon />} onClick={share}>
          {label}
        </Button>
      ) : (
        <Tooltip title={t("common.shareCopy")}>
          <IconButton onClick={share} aria-label={t("common.share")}>
            <ShareIcon />
          </IconButton>
        </Tooltip>
      )}
      <Snackbar
        open={copied}
        autoHideDuration={2000}
        onClose={() => setCopied(false)}
        message={t("common.shareCopied", { url })}
      />
    </>
  );
}
