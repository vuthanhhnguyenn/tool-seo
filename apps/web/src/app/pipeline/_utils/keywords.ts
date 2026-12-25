import { effective, type CandidateListSchema } from "@seo/shared";
import type { z } from "zod";

type Candidate = z.infer<typeof CandidateListSchema>["items"][number];

/** Chữ thường, không dấu, để so hai từ khóa. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

/** Từ khóa của nhiều danh sách, bỏ trùng và bỏ từ khóa chính. */
export function mergeUniqueKeywords(focus: string, lists: string[][], max = 30): string[] {
  const seen = new Set<string>([normalizeText(focus)]);
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const kw = raw.trim();
      const key = normalizeText(kw);
      if (!kw || seen.has(key)) continue;
      seen.add(key);
      out.push(kw);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const MAX_KEYWORD_WORDS = 7;

/** Một cụm người ta gõ vào Google, không phải cả câu tiêu đề chép từ bài đối thủ ("Cách 2: Dùng…", "Lưu ý quan trọng: …"). */
export function looksLikeKeyword(text: string): boolean {
  const value = text.trim();
  return value.split(/\s+/).length <= MAX_KEYWORD_WORDS && !/[:;.!?()|–—]/.test(value) && !/^(?:phần|bước|cách|mục|chương) (?:này|\d+)/i.test(value);
}

/** Từ khóa của bài top đáng đưa vào bài: đã duyệt trước, rồi tới từ khóa nhiều đối thủ cùng nhắm. */
export function topCandidates(focus: string, candidates: Candidate[], max = 15): Candidate[] {
  const focusKey = normalizeText(focus);
  const all = candidates.filter((c) => {
    const dec = effective(c.decision);
    if (dec === "rejected") return false;
    if (normalizeText(effective(c.keyword)) === focusKey) return false;
    if (dec !== "approved" && (c.consensus?.label === "loai" || !looksLikeKeyword(effective(c.keyword)))) return false;
    return true;
  });

  const rankOf = (c: (typeof all)[number]) => {
    const isApproved = effective(c.decision) === "approved" ? 1 : 0;
    const labelRank =
      c.consensus?.label === "nen_viet" ? 2 : c.consensus?.label === "can_nhac" ? 1 : 0;
    const domains = new Set(c.evidence.map((e) => e.domain)).size;
    const evidenceCount = c.evidence.length;
    return { isApproved, labelRank, domains, evidenceCount };
  };

  const sorted = [...all].sort((a, b) => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    return (
      rb.isApproved - ra.isApproved ||
      rb.labelRank - ra.labelRank ||
      rb.domains - ra.domains ||
      rb.evidenceCount - ra.evidenceCount
    );
  });

  const approved = sorted.filter((c) => effective(c.decision) === "approved");
  const rest = sorted.filter((c) => effective(c.decision) !== "approved");
  return [...approved, ...rest.slice(0, Math.max(0, max - approved.length))];
}
