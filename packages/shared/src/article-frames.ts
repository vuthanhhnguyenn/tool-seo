/**
 * The kinds of article the tool can plan, in the order a keyword is tried against them.
 * The Writer reads the same list from apps/writer/writer/article-frames.json; a test keeps the two equal.
 */
export interface ArticleFrame {
  id: string;
  name: string;
  example: string;
  pageType: "blog" | "product";
  /** The least and the most words an article of this kind gets when its length follows the top pages. */
  words: [number, number];
  /** A format at least one section must have. */
  format?: "bang" | "cac_buoc";
  minH3?: number;
  /** Words in the keyword that call for this kind; empty for the kind used when nothing else fits. */
  pattern: string;
}

export const ARTICLE_FRAMES: ArticleFrame[] = [
  {id: "bao_gia", name: "Báo giá", example: "giá thùng carton", pageType: "product", words: [1200, 1800], format: "bang", pattern: "báo giá|bảng giá|giá(?! (?:rẻ|tốt|đỡ|kệ|trị|treo))|chi phí|bao nhiêu tiền"},
  {id: "dat_san_xuat", name: "Đặt sản xuất, in ấn", example: "in hộp giấy theo yêu cầu", pageType: "product", words: [1400, 2000], pattern: "in|sản xuất|gia công|theo yêu cầu|xưởng|thiết kế|đặt (?:làm|may)"},
  {id: "san_pham", name: "Một sản phẩm", example: "hộp carton 20x15x10", pageType: "product", words: [1000, 1600], pattern: "\\d+x\\d+\\w*|\\d+ ?(?:cm|mm|kg|micron)"},
  {id: "danh_muc", name: "Danh mục", example: "hộp nắp gài", pageType: "product", words: [1600, 2500], format: "bang", pattern: ""},
  {id: "so_sanh", name: "So sánh", example: "sóng B hay sóng E", pageType: "blog", words: [1200, 2000], format: "bang", pattern: "so sánh|vs|hay(?= (?!gặp|dùng|bị|hỏi|nhất))|khác (?:nhau|gì|với)|phân biệt"},
  {id: "tra_cuu", name: "Tra cứu", example: "mã FEFCO", pageType: "blog", words: [3000, 3500], minH3: 8, pattern: "mã(?! (?:vạch|qr|giảm))|bảng(?! giá)|ký hiệu|tiêu chuẩn|quy chuẩn|phân loại|thuật ngữ|các (?:loại|kiểu|dạng)"},
  {id: "huong_dan", name: "Hướng dẫn", example: "cách đo thùng carton", pageType: "blog", words: [1200, 2000], format: "cac_buoc", pattern: "cách|hướng dẫn|làm sao|làm thế nào|các bước|quy trình|mẹo|tự làm"},
  {id: "ung_dung", name: "Ứng dụng theo ngành", example: "thùng đựng nông sản", pageType: "blog", words: [1400, 2200], pattern: "đựng(?! .*là gì)|ứng dụng|đóng gói|chuyển nhà|cho (?:ngành|shop|xưởng|kho|cửa hàng)|vận chuyển"},
  {id: "kien_thuc", name: "Kiến thức", example: "màng PE là gì", pageType: "blog", words: [1200, 2500], pattern: ""},
];

/** "auto": the keyword decides. */
export const AUTO_FRAME = "auto";
const plain = (text: string) => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}_]+/gu)?.join(" ") ?? "";

const kindOf = (pageType: string) => (pageType === "product" ? "product" : "blog");
const frameById = (id: string) => ARTICLE_FRAMES.find((frame) => frame.id === id);

export function detectFrame(keyword: string, pageType: string): ArticleFrame {
  const kind = kindOf(pageType);
  const found = ARTICLE_FRAMES.find((f) => f.pageType === kind && f.pattern && new RegExp(` (?:${f.pattern})(?= |$)`, "u").test(` ${plain(keyword)}`));
  return found ?? frameById(kind === "product" ? "danh_muc" : "kien_thuc")!;
}

/** The frame an article gets. A frame a person added is not in this list, so it takes the room of the detected one. */
export function frameFor(keyword: string, pageType: string, chosen: string = AUTO_FRAME): ArticleFrame {
  const picked = frameById(chosen);
  return picked && picked.pageType === kindOf(pageType) ? picked : detectFrame(keyword, pageType);
}
