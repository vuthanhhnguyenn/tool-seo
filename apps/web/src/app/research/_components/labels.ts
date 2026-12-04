import type { DropReason, Intent, KeywordSource, KeywordStatus, RunStatus, SerpState } from "@seo/shared";

export const RUN_STATUS: Record<RunStatus, string> = {
  collecting: "Đang thu thập",
  filtering: "Đang lọc",
  awaiting_budget: "Chờ bạn duyệt hạn mức",
  searching: "Đang tra Google",
  clustering: "Đang phân cụm",
  done: "Xong",
  failed: "Lỗi",
};
export const BUSY: RunStatus[] = ["collecting", "filtering", "searching", "clustering"];

export const KEYWORD_STATUS: Record<KeywordStatus, string> = {
  new: "Mới",
  keep: "Giữ",
  drop: "Loại",
  review: "Cần xem",
};
export const SOURCE: Record<KeywordSource, string> = {
  seed: "Từ gốc",
  ai: "AI sinh",
  paa: "Người khác hỏi",
  related: "Tìm kiếm liên quan",
};
export const SERP: Record<SerpState, string> = { none: "", pending: "Chờ tra", done: "Đã tra", failed: "Tra lỗi" };
export const INTENT: Record<Intent, string> = {
  informational: "Tìm thông tin",
  commercial: "So sánh trước khi mua",
  transactional: "Muốn mua",
  navigational: "Tìm đúng một trang",
};
export const DROP: Record<DropReason, string> = {
  khac_nganh: "Khác ngành",
  ten_doi_thu: "Tên đối thủ",
  khong_ban_san_pham_nay: "Không bán sản phẩm này",
  trung_bien_the: "Trùng biến thể",
  luot_tim_thap: "Lượt tìm thấp",
  y_dinh_khong_phuc_vu: "Ý định không phục vụ",
};
