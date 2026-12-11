import type { DropReason, Intent, KeywordSource, KeywordStatus, RunStatus } from "@seo/shared";

export const RUN_STATUS: Record<RunStatus, string> = {
  collecting: "Đang thu thập",
  filtering: "Đang lọc",
  awaiting_budget: "Chờ gom cụm",
  searching: "Đang tra",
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
  ads: "Google Ads",
  ai: "AI đề xuất",
  suggest: "Gợi ý tìm kiếm",
  paa: "Người khác hỏi",
  related: "Tìm kiếm liên quan",
};
export const INTENT: Record<Intent, string> = {
  informational: "Tìm hiểu (Informational)",
  commercial: "So sánh / Tham khảo (Commercial)",
  transactional: "Mua hàng (Transactional)",
  navigational: "Điều hướng (Navigational)",
};
export const INTENT_SHORT: Record<Intent, string> = {
  informational: "Tìm hiểu",
  commercial: "So sánh",
  transactional: "Mua hàng",
  navigational: "Điều hướng",
};
export const DROP: Record<DropReason, string> = {
  khac_nganh: "Khác ngành",
  ten_doi_thu: "Tên đối thủ",
  khong_ban_san_pham_nay: "Không bán sản phẩm này",
  trung_bien_the: "Trùng biến thể",
  luot_tim_thap: "Lượt tìm thấp",
  y_dinh_khong_phuc_vu: "Ý định không phục vụ",
  sai_chinh_ta: "Sai chính tả",
};
