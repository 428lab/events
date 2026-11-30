import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TalkMaterialInput, TalkMaterialsResponse } from "@eventer/shared";
import { api } from "./client.js";

/** 参加者が出した発表資料（docs/talk-materials.md）。定期の取り直しはしない（出す・直す・消す・付けるで取り直す） */
export function useTalkMaterials(eventId: string) {
  return useQuery({
    queryKey: ["event", eventId, "talk-materials"],
    enabled: Boolean(eventId),
    queryFn: () => api.get<TalkMaterialsResponse>(`/events/${eventId}/talk-materials`),
  });
}

/** 出す（id なし）・直す（id あり）・消す・コマに付ける。終わったら一覧とタイムテーブルを取り直す
 * （コマに付けると、空いていたコマの資料 URL と登壇者も埋まるため） */
export function useTalkMaterialMutations(eventId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["event", eventId, "talk-materials"] });
    void qc.invalidateQueries({ queryKey: ["event", eventId, "timetable"] });
  };
  const save = useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: TalkMaterialInput }) =>
      id
        ? api.patch(`/events/${eventId}/talk-materials/${id}`, input)
        : api.post(`/events/${eventId}/talk-materials`, input),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/events/${eventId}/talk-materials/${id}`),
    onSuccess: refresh,
  });
  const attach = useMutation({
    mutationFn: ({ id, scheduleItemId }: { id: string; scheduleItemId: string | null }) =>
      api.put(`/events/${eventId}/talk-materials/${id}/schedule-item`, { scheduleItemId }),
    onSuccess: refresh,
  });
  return { save, remove, attach };
}
