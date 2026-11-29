import { expect, it } from "vitest";
import { managementLinks } from "./EventManagementLinks.js";

/** 運営メニューの「当日」に、出会いランキング（運営用）がある（オーナー 2026-11-29）。スタッフにだけ出す */
it("運営メニューの当日に出会いランキング（運営用）を出す。スタッフ以外には出さない", () => {
  const find = (isStaff: boolean) =>
    managementLinks({ isStaff, attendanceCheck: false, chatAvailable: false, inquiryUnread: 0 })
      .find((l) => l.path === "meet-ranking/staff");
  expect(find(true)).toMatchObject({ group: "day", labelKey: "staffOps.meetRankingTitle" });
  expect(find(false)).toBeUndefined();
});
