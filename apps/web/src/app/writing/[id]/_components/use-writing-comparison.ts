"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BeHttpError, callBe } from "@/lib/be-client";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { getWritingGroup, groupedArticleUrl, selectWritingVariant, type WritingGroup } from "../../_utils/group-contract";
import { groupedSections } from "../_utils/variant-sections";
import type { ReadingAnchor } from "../_utils/compare";
import { flushPendingAutosaves } from "../_utils/use-autosave";


export function useWritingComparison(articleId: number, groupId: string | undefined) {
  const router = useRouter();
  const [record, setRecord] = useState<WritingGroup>();
  const [peer, setPeer] = useState<ArticleDetail | null>(null);
  const [loadingPeer, setLoadingPeer] = useState(false);
  const mounted = useRef(false);
  const group = record?.id === groupId ? record : undefined;

  const reloadGroup = useCallback(async () => {
    if (!groupId) return;
    const loaded = await getWritingGroup(groupId);
    if (loaded.id !== groupId || !loaded.variants.some((variant) => variant.articleId === articleId)) return;
    if (mounted.current) setRecord((old) => old?.id === loaded.id && old.revision > loaded.revision ? old : loaded);
    return loaded;
  }, [groupId, articleId]);

  useEffect(() => {
    mounted.current = true;
    void reloadGroup().catch(() => undefined);
    return () => { mounted.current = false; };
  }, [reloadGroup]);

  async function showConflict(cause: unknown) {
    if (!(cause instanceof BeHttpError) || cause.status !== 409) throw cause;
    const refreshed = await reloadGroup().catch(() => undefined);
    throw new Error(refreshed
      ? "Nhóm hoặc bản viết đã thay đổi. Hãy kiểm tra trạng thái nhóm vừa tải lại rồi thử lại."
      : "Nhóm hoặc bản viết đã thay đổi. Chưa tải lại được trạng thái nhóm.");
  }

  async function select(expectedVersionId: number | null, confirmUnapprove: boolean) {
    if (!group || expectedVersionId === null) throw new Error("Hãy lưu bản viết trước khi chọn.");
    try {
      const updated = await selectWritingVariant(group.id, {
        articleId,
        expectedVersionId,
        expectedRevision: group.revision,
        confirmUnapprove,
      });
      if (updated.id !== group.id || updated.selectedArticleId !== articleId) throw new Error("Máy chủ chưa xác nhận bản được chọn.");
      if (mounted.current) setRecord((old) => old?.id === updated.id && old.revision > updated.revision ? old : updated);
    } catch (cause) {
      await showConflict(cause);
    }
  }

  async function view(targetId: number, anchor: ReadingAnchor | null) {
    if (!group?.variants.some((variant) => variant.articleId === targetId)) return;
    const target = await callBe(ArticleDetailSchema, `writing/articles/${targetId}`);
    if (target.id !== targetId || !target.draft) throw new Error("Bản này chưa có nội dung để đọc.");
    if (!(await flushPendingAutosaves())) throw new Error("Chưa lưu được bài. Hãy thử lưu lại.");
    if (mounted.current) router.push(groupedArticleUrl(targetId, group.id, anchor), { scroll: false });
  }

  async function togglePeer() {
    if (!group || loadingPeer) return;
    if (peer) { setPeer(null); return; }
    const other = group.variants.find((variant) => variant.articleId !== articleId);
    if (!other) return;
    setLoadingPeer(true);
    try {
      const target = await callBe(ArticleDetailSchema, `writing/articles/${other.articleId}`);
      if (target.id !== other.articleId || !target.draft) throw new Error("Bản đối chiếu chưa có nội dung để đọc.");
      if (mounted.current) setPeer(target);
    } finally {
      if (mounted.current) setLoadingPeer(false);
    }
  }

  const peerSections = groupedSections(peer, group?.snapshot?.sections).flatMap(
    ({ sectionId, heading, text }) => sectionId ? [{ sectionId, heading, text }] : [],
  );

  return { group, select, view, showConflict, togglePeer, peer, peerSections, loadingPeer, reloadGroup };
}
