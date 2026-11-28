import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@mui/material";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import { useMe } from "../api/hooks.js";
import { BigQrDialog } from "./BigQrDialog.js";

/**
 * イベント画面のファーストビューから、出会いのQR（見せる・読み取る）をすぐ開くボタン。
 * プロフィール・ライセンスカードと同じ全画面QR（BigQrDialog）を開く。
 * 出すのは、確定メンバーで、いま出会いを記録できる時間帯（開始30分前〜終了2時間後）だけ。
 * それ以外の時間に読んでも記録されないので、ボタンも出さない
 */
export function MeetQrButton({ show }: { show: boolean }) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  if (!show || !me) return null;
  return (
    <>
      <Button size="small" variant="contained" startIcon={<HandshakeOutlinedIcon />} onClick={() => setOpen(true)}>
        {t("eventDetail.meetQr")}
      </Button>
      <BigQrDialog
        open={open}
        onClose={() => setOpen(false)}
        name={me.globalName ?? me.username}
        avatarUrl={me.avatarUrl}
      />
    </>
  );
}
