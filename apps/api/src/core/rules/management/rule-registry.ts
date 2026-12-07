import type {
  ManagedRuleEnforce,
  ManagedRuleLevel,
  RuleModule,
} from '@seo/shared';
import { competitorPreflightRules } from '../../../modules/competitor-research/rules/preflight.rules';
import { classifyRules } from '../../../modules/competitor-research/rules/classify.rules';
import { reviewRules } from '../../../modules/competitor-research/rules/review.rules';
import { referenceOutlineRules } from '../../../modules/competitor-research/rules/outline.rules';
import {
  nameRules,
  pairRules,
} from '../../../modules/keyword-research/rules/cluster.rules';
import { expandRules } from '../../../modules/keyword-research/rules/expand.rules';
import { filterRules } from '../../../modules/keyword-research/rules/filter.rules';
import { groupRules } from '../../../modules/keyword-research/rules/group.rules';
import { preflightRules as kwPreflightRules } from '../../../modules/keyword-research/rules/preflight.rules';
import { sourceRules } from '../article/source.rules';
import { structureRules } from '../article/structure.rules';
import { styleRules } from '../article/style.rules';
import { surfaceRules } from '../article/surface.rules';
import { editRules } from '../edit/edit.rules';
import type { Rule } from '../engine/types';
import { htmlRules } from '../export/html.rules';
import { ARTICLE_JUDGE_IDS, OUTLINE_JUDGE_IDS } from '../judge/judge';
import { briefRules } from '../outline/brief.rules';
import { outlineRules } from '../outline/outline.rules';

export type RegistryRuleEntry = {
  key: string;
  id: string;
  module: RuleModule;
  step: string;
  title: string;
  description: string;
  defaultLevel: ManagedRuleLevel;
  enforce: ManagedRuleEnforce[];
};

export type PhraseGroupMeta = {
  key: string;
  label: string;
  description: string;
};

const RULE_META: Record<string, { title: string; description: string }> = {
  // Preflight
  'PF-01': {
    title: 'Kiểm tra chất lượng đầu vào',
    description:
      'Cảnh báo hoặc chặn khi thiếu dữ liệu đầu vào tối thiểu (từ khóa, sản phẩm hoặc số trang đối thủ).',
  },
  'PF-04': {
    title: 'Kiểm tra ngôn ngữ & vùng tìm kiếm',
    description:
      'Đảm bảo cấu hình khu vực và ngôn ngữ khớp thị trường Việt Nam.',
  },
  'PF-06': {
    title: 'Chặn đầu vào rỗng / không hợp lệ',
    description:
      'Chặn chạy pipeline khi từ khóa hạt giống hoặc danh sách mục tiêu bị rỗng hoặc sai định dạng.',
  },
  'PF-08': {
    title: 'Cảnh báo quy mô dữ liệu lớn',
    description:
      'Cảnh báo khi số lượng từ khóa hoặc trang vượt ngưỡng khuyến nghị để tránh tốn chi phí.',
  },
  // General rules
  'G-01': {
    title: 'Đúng danh mục sản phẩm Hupuna',
    description:
      'Chặn nội dung/từ khóa đi chệch sang sản phẩm công ty không kinh doanh hoặc bịa thông số.',
  },
  'G-02': {
    title: 'Không bịa số liệu / nguồn',
    description:
      'Mọi con số, thông số kỹ thuật hoặc trích dẫn phải có căn cứ trong dữ liệu nguồn.',
  },
  'G-04': {
    title: 'Lý do AI rõ ràng, ngắn gọn',
    description:
      'Lý do giải thích của AI không được chung chung, trống hoặc dài dòng quá 2 câu.',
  },
  'G-05': {
    title: 'Độ chắc chắn hợp lệ (0–1)',
    description: 'Chỉ số confidence AI trả về phải nằm trong khoảng 0 đến 1.',
  },
  'G-07': {
    title: 'Không lặp ý giữa các mục',
    description:
      'Phát hiện tiêu đề/ý chính bị trùng lặp ngữ nghĩa trong cùng bài hoặc dàn ý.',
  },
  'G-09': {
    title: 'Không nhắc tên đối thủ cạnh tranh',
    description:
      'Chặn nhắc trực tiếp tên thương hiệu đối thủ trong dàn ý hoặc bài viết.',
  },
  'G-10': {
    title: 'Trích dẫn khớp nguồn thực tế',
    description:
      'Mọi trích dẫn trong bài viết phải đối chiếu được với nguồn đã cấp.',
  },
  'G-11': {
    title: 'Độ dài đoạn văn cân đối',
    description: 'Tránh đoạn văn quá dài hoặc quá cụt gây khó đọc trên web.',
  },
  'G-14': {
    title: 'Bám sát phạm vi đầu vào',
    description:
      'AI chỉ được đánh giá/gợi ý trên đúng ID hoặc từ khóa nằm trong danh sách đầu vào.',
  },
  'G-16': {
    title: 'Chặn nội dung nhạy cảm / lỗi định dạng',
    description:
      'Chặn ký tự rác, mã HTML lỗi hoặc cam kết vượt quá chính sách công ty.',
  },
  'G-17': {
    title: 'Tính nhất quán thuật ngữ',
    description:
      'Dùng thống nhất tên sản phẩm, đơn vị đo và xưng hô xuyên suốt bài.',
  },
  'G-19': {
    title: 'Hạn chế cụm từ sáo rỗng / từ nối lặp',
    description:
      'Tránh lặp đi lặp lại các cụm từ nối máy móc hoặc cấu trúc câu rập khuôn của AI.',
  },
  // Keyword Research
  'KW-03': {
    title: 'Mở rộng từ khóa hợp lệ',
    description:
      'Từ khóa mở rộng phải đúng tiếng Việt, không rỗng và không trùng lặp.',
  },
  'KW-05': {
    title: 'Đủ độ đa dạng ý định tìm kiếm',
    description:
      'Bộ từ khóa mở rộng không bị thiên lệch quá mức vào 1 nhóm duy nhất.',
  },
  'FI-05': {
    title: 'Lý do lọc từ khóa đầy đủ',
    description: 'Mỗi quyết định giữ/loại từ khóa phải đi kèm lý do rõ ràng.',
  },
  'PG-01': {
    title: 'Nhóm sản phẩm hợp lệ',
    description:
      'Mỗi từ khóa phải được gán vào nhóm sản phẩm hợp lệ trong danh mục.',
  },
  'PG-02': {
    title: 'Không bỏ sót từ khóa khi gom nhóm',
    description:
      'Tất cả từ khóa đầu vào đều phải xuất hiện trong kết quả gom nhóm.',
  },
  'PG-03': {
    title: 'Không tạo nhóm rỗng / trùng tên',
    description: 'Tên nhóm sản phẩm không được trùng lặp hoặc rỗng.',
  },
  'CL-01': {
    title: 'Phân cụm cùng ý định tìm kiếm',
    description: 'Cặp từ khóa gộp cùng cụm phải chia sẻ chung intent tìm kiếm.',
  },
  'CL-02': {
    title: 'Ngưỡng tương đồng SERP hợp lý',
    description:
      'Kiểm tra tỷ lệ trùng URL SERP khi quyết định gộp hoặc tách cụm.',
  },
  'CL-03': {
    title: 'Tên cụm ngắn gọn, đúng chủ đề',
    description: 'Tên cụm từ khóa phải rõ nghĩa, phản ánh đúng từ khóa chính.',
  },
  'CL-04': {
    title: 'Chọn đúng Focus Keyword',
    description:
      'Từ khóa chính của cụm phải nằm trong danh sách từ khóa của cụm đó.',
  },
  'CL-05': {
    title: 'Không trùng lặp giữa từ khóa chính & phụ',
    description: 'Secondary keywords không được trùng với focus keyword.',
  },
  'CL-06': {
    title: 'Tính nhất quán phân cặp',
    description: 'Quyết định gộp/tách phải nhất quán với bằng chứng SERP.',
  },
  // Competitor Research
  'TY-02': {
    title: 'Phân loại trang & Intent hợp lệ',
    description:
      'Loại trang phải thuộc 8 nhóm chuẩn; trang không liên quan bắt buộc intent = null.',
  },
  'CO-01': {
    title: 'Đủ bằng chứng đối thủ',
    description:
      'Mỗi phương án dàn ý tham khảo phải viện dẫn được dữ liệu/từ khóa thực tế từ đối thủ.',
  },
  'CO-05': {
    title: 'Không sao chép nguyên văn tiêu đề đối thủ',
    description:
      'Chặn tiêu đề dàn ý giống hệt tiêu đề của một trang đối thủ trên SERP.',
  },
  'CO-06': {
    title: 'Độ phủ từ khóa chính trong dàn ý',
    description:
      'Từ khóa chính phải xuất hiện tự nhiên trong tiêu đề/H1 và các mục trọng tâm.',
  },
  // Outline
  'OL-01': {
    title: 'Độ dài tiêu đề SEO (50–65 ký tự)',
    description:
      'Tiêu đề bài viết phải nằm trong khoảng 50–65 ký tự và chứa từ khóa chính.',
  },
  'OL-02': {
    title: 'Tránh tiêu đề câu view / giật tít',
    description:
      'Không dùng các cụm từ câu view, hứa hẹn quá đà trong tiêu đề và H2/H3.',
  },
  'OL-03': {
    title: 'Độ dài Meta Description (140–160 ký tự)',
    description:
      'Meta description chuẩn SEO từ 140–160 ký tự, có từ khóa chính và lời kêu gọi tự nhiên.',
  },
  'OL-04': {
    title: 'Cấu trúc H1 duy nhất & hợp lệ',
    description:
      'Mỗi bài chỉ có 1 thẻ H1 rõ ràng, không trùng lặp nguyên văn với H2.',
  },
  'OL-05': {
    title: 'Số lượng & độ sâu H2/H3 hợp lý',
    description: 'Dàn ý có đủ số mục H2 cần thiết và phân cấp H2 → H3 logic.',
  },
  'OL-07': {
    title: 'Khớp intent với Brief',
    description: 'Cấu trúc dàn ý phải đáp ứng đúng ý định tìm kiếm của brief.',
  },
  'OL-08': {
    title: 'Gắn nguồn cho các mục kỹ thuật',
    description:
      'Các mục có thông số cần tham chiếu đúng nguồn dữ liệu Hupuna.',
  },
  'OL-10': {
    title: 'Đúng định dạng bài theo Brief',
    description:
      'Dàn ý phải khớp loại bài (blog, trang sản phẩm, danh mục) đã chọn.',
  },
  'OL-11': {
    title: 'Không dùng cụm kết bài chung chung',
    description: 'Tránh các tiêu đề mục như "Kết luận", "Tổng kết" sáo rỗng.',
  },
  'OL-12': {
    title: 'Thứ tự mục logic từ tổng quan đến chi tiết',
    description:
      'Trình tự H2/H3 phải mạch lạc theo hành trình đọc của khách hàng.',
  },
  'OL-13': {
    title: 'Không lạm dụng nhồi từ khóa trong Heading',
    description: 'Tránh lặp cứng từ khóa chính ở mọi thẻ H2/H3.',
  },
  'OL-14': {
    title: 'Độ dài thẻ Heading vừa phải',
    description:
      'Các thẻ H2/H3 ngắn gọn, súc tích, không viết thành cả đoạn văn.',
  },
  'OL-15': {
    title: 'Có mục giải đáp / ứng dụng thực tế',
    description:
      'Dàn ý nên có phần hướng dẫn chọn mua, ứng dụng hoặc câu hỏi thường gặp.',
  },
  'OL-16': {
    title: 'Cảnh báo mật độ từ khóa phụ',
    description:
      'Kiểm tra tỷ lệ từ khóa phụ đã được phân bổ vào các mục H2/H3.',
  },
  'OL-17': {
    title: 'Không có mục H2 rỗng hoặc trùng nhau',
    description: 'Mỗi thẻ H2 phải có ý chính riêng biệt, không trùng lặp.',
  },
  'OL-18': {
    title: 'Không dùng thuật ngữ nội bộ trong Heading',
    description:
      'Tránh đưa mã nội bộ, thuật ngữ khó hiểu ra tiêu đề công khai.',
  },
  'OL-19': {
    title: 'Slug URL chuẩn SEO',
    description:
      'Slug chỉ dùng chữ thường không dấu, nối bằng dấu gạch ngang, ngắn gọn và chứa từ khóa chính.',
  },
  'OL-20': {
    title: 'Cảnh báo độ dài ước tính bài viết',
    description: 'Ước lượng số từ phù hợp với loại bài và đối thủ top đầu.',
  },
  'OL-21': {
    title: 'Không có ký tự đặc biệt thừa trong tiêu đề',
    description: 'Tránh dấu chấm than kép, viết hoa toàn bộ hoặc ký hiệu rác.',
  },
  // Article Writing & Edit & Export
  'WR-01': {
    title: 'Bám sát cấu trúc dàn ý đã duyệt',
    description:
      'Bài viết phải giữ đủ các mục H2/H3 đã được duyệt ở bước dàn ý.',
  },
  'WR-02': {
    title: 'Đủ dữ liệu & trích dẫn nguồn',
    description:
      'Các khẳng định kỹ thuật phải có nguồn kiểm chứng từ tài liệu công ty.',
  },
  'WR-03': {
    title: 'Phân bổ từ khóa chính & phụ tự nhiên',
    description:
      'Từ khóa chính xuất hiện ở mở bài, thân bài và không bị nhồi nhét.',
  },
  'WR-04': {
    title: 'Không chứa cụm từ cấm',
    description:
      'Chặn tuyệt đối các từ/cụm từ nằm trong danh sách cấm của công ty.',
  },
  'WR-06': {
    title: 'Không dùng cụm mở bài sáo rỗng',
    description:
      'Tránh các câu mở đầu kiểu AI quen thuộc ("Trong thời đại 4.0...").',
  },
  'WR-08': {
    title: 'Kiểm soát từ siêu cấp (nhất, tuyệt đối...)',
    description:
      'Chặn khẳng định tuyệt đối không có căn cứ trừ danh sách ngoại lệ.',
  },
  'WR-09': {
    title: 'Định dạng đoạn văn & danh sách sạch',
    description: 'Tránh markdown lỗi, ký tự thừa hoặc đoạn văn dính liền.',
  },
  'WR-10': {
    title: 'Đúng giọng văn & xưng hô Hupuna',
    description:
      'Xưng hô thống nhất ("Hupuna" – "bạn"), tự nhiên, chuyên nghiệp.',
  },
  'WR-13': {
    title: 'Hạn chế từ tiếng Anh không cần thiết',
    description:
      'Ưu tiên tiếng Việt tự nhiên, không chêm từ tiếng Anh tùy tiện.',
  },
  'WR-14': {
    title: 'Chặn cam kết/bảo hành sai chính sách',
    description:
      'Không tự ý đưa ra cam kết an toàn, bảo hành hoặc số liệu ước đoán.',
  },
  'WR-18': {
    title: 'Chống đạo văn so với đối thủ',
    description:
      'Phát hiện đoạn văn trùng lặp quá ngưỡng với nội dung trang đối thủ.',
  },
  'WR-19': {
    title: 'Giữ nguyên phần không yêu cầu sửa khi Edit',
    description:
      'Khi chỉnh sửa cục bộ 1 đoạn, không làm hỏng cấu trúc phần còn lại.',
  },
  'WR-24': {
    title: 'Đủ độ dài tối thiểu bài viết',
    description:
      'Chặn bài viết bị cụt, thiếu nội dung so với yêu cầu tối thiểu.',
  },
  'WR-27': {
    title: 'Không viện dẫn mơ hồ',
    description:
      'Tránh cụm "theo các chuyên gia", "nhiều nghiên cứu chỉ ra" không rõ nguồn.',
  },
  'WR-31': {
    title: 'Không lộ câu nhắc hệ thống / placeholder',
    description:
      'Chặn các chuỗi `[TODO]`, `{{...}}` hoặc lời nhắc AI còn sót lại.',
  },
  'WR-41': {
    title: 'Chặn dư âm chatbot',
    description:
      'Chặn các câu kiểu "Hy vọng bài viết hữu ích", "Tôi có thể giúp gì thêm".',
  },
  'WR-45': {
    title: 'Tránh câu triết lý sáo rỗng',
    description:
      'Loại bỏ các câu văn triết lý chung chung không mang giá trị thực tế.',
  },
  'WR-48': {
    title: 'Tránh phóng đại ý nghĩa',
    description: 'Không thổi phồng vai trò sản phẩm vượt quá thực tế sử dụng.',
  },
  'EX-05': {
    title: 'HTML xuất bản sạch & hợp lệ',
    description:
      'Kiểm tra HTML xuất sang WordPress không chứa thẻ script, style rác hoặc thẻ đóng mở lỗi.',
  },
};

export const PHRASE_GROUP_META: PhraseGroupMeta[] = [
  {
    key: 'banned',
    label: 'Từ / cụm từ cấm tuyệt đối',
    description: 'Các cụm từ không được phép xuất hiện trong bài viết.',
  },
  {
    key: 'openingOnly',
    label: 'Mở bài sáo rỗng',
    description: 'Các câu mở đầu mang văn phong AI quen thuộc cần tránh.',
  },
  {
    key: 'chatbot',
    label: 'Dư âm chatbot',
    description: 'Câu giao tiếp kiểu trợ lý ảo còn sót lại trong bài.',
  },
  {
    key: 'superlatives',
    label: 'Từ siêu cấp / tuyệt đối',
    description: 'Các từ khẳng định tuyệt đối (tốt nhất, số 1, 100%...).',
  },
  {
    key: 'superlativeAllow',
    label: 'Ngoại lệ từ siêu cấp',
    description: 'Các cụm chứa từ siêu cấp nhưng được phép dùng theo ngữ cảnh.',
  },
  {
    key: 'vagueAuthority',
    label: 'Viện dẫn mơ hồ',
    description:
      'Cụm dẫn nguồn không cụ thể (theo chuyên gia, nhiều nghiên cứu...).',
  },
  {
    key: 'dataOnly',
    label: 'Cụm đòi hỏi số liệu thật',
    description: 'Chỉ được dùng khi có số liệu xác thực từ nguồn.',
  },
  {
    key: 'connectors',
    label: 'Từ nối lặp máy móc',
    description: 'Các từ nối hay bị AI lặp đầu đoạn.',
  },
  {
    key: 'structures',
    label: 'Cấu trúc câu rập khuôn',
    description: 'Mẫu câu AI lặp lại nhiều lần trong 1 bài.',
  },
  {
    key: 'contrasts',
    label: 'Cụm đối lập sáo rỗng',
    description: 'Mẫu "không chỉ... mà còn..." bị lạm dụng.',
  },
  {
    key: 'philosophy',
    label: 'Câu triết lý giả',
    description: 'Câu văn cảm thán/triết lý chung chung.',
  },
  {
    key: 'inflation',
    label: 'Phóng đại ý nghĩa',
    description: 'Cụm từ thổi phồng tầm quan trọng sản phẩm.',
  },
  {
    key: 'selfReference',
    label: 'Tự xưng sai chuẩn',
    description: 'Các cách xưng hô không khớp quy chuẩn Hupuna – bạn.',
  },
  {
    key: 'competitors',
    label: 'Tên đối thủ cạnh tranh',
    description: 'Danh sách tên thương hiệu đối thủ cần chặn nhắc trong bài.',
  },
  {
    key: 'commitments',
    label: 'Cam kết vượt chính sách',
    description: 'Các lời hứa bảo hành/hoàn tiền chưa được duyệt.',
  },
  {
    key: 'safetyClaims',
    label: 'Khẳng định an toàn/chứng nhận',
    description: 'Tuyên bố về an toàn/tiêu chuẩn cần có giấy tờ.',
  },
  {
    key: 'storyClaims',
    label: 'Bịa chuyện / trải nghiệm giả',
    description: 'Cụm từ kể chuyện khách hàng không có thật.',
  },
  {
    key: 'estimates',
    label: 'Ước lượng không căn cứ',
    description: 'Cụm ước chừng số liệu mà không có nguồn.',
  },
  {
    key: 'competitorComparisons',
    label: 'So sánh hạ bệ đối thủ',
    description: 'Cụm so sánh trực tiếp gây rủi ro pháp lý.',
  },
  {
    key: 'closingLines',
    label: 'Câu kết bài khuôn mẫu',
    description: 'Câu kết bài chung chung kiểu AI.',
  },
  {
    key: 'englishWords',
    label: 'Từ tiếng Anh hạn chế dùng',
    description: 'Các từ tiếng Anh nên thay bằng tiếng Việt tự nhiên.',
  },
  {
    key: 'internalTerms',
    label: 'Thuật ngữ nội bộ',
    description: 'Thuật ngữ nội bộ không nên đưa ra tiêu đề/bài công khai.',
  },
  {
    key: 'baitHeadings',
    label: 'Tiêu đề câu view / giật tít',
    description: 'Cụm từ giật tít không phù hợp chuẩn B2B.',
  },
  {
    key: 'genericEndings',
    label: 'Heading kết bài chung chung',
    description: 'Tiêu đề H2 kiểu "Kết luận", "Lời kết".',
  },
  {
    key: 'callToAction',
    label: 'Lời kêu gọi hành động (CTA)',
    description: 'Các mẫu CTA chuẩn hoặc cần kiểm soát mật độ.',
  },
];

function collectFromRules<I>(
  module: RuleModule,
  step: string,
  rules: Rule<I>[],
): RegistryRuleEntry[] {
  return rules.map((r) => {
    const meta = RULE_META[r.id];
    return {
      key: `${module}:${step}:${r.id}`,
      id: r.id,
      module,
      step,
      title: meta?.title ?? `Quy tắc ${r.id}`,
      description:
        meta?.description ??
        `Quy tắc kiểm tra tự động ${r.id} thuộc bước ${step} (${module}).`,
      defaultLevel: r.level,
      enforce: [...r.enforce],
    };
  });
}

function collectJudgeRules(
  step: string,
  ids: readonly string[],
): RegistryRuleEntry[] {
  return ids.map((id) => {
    const meta = RULE_META[id];
    return {
      key: `judge:${step}:${id}`,
      id,
      module: 'judge',
      step,
      title: meta?.title ?? `AI Judge ${id}`,
      description:
        meta?.description ??
        `Quy tắc chấm ngữ nghĩa bằng AI Judge cho mã ${id} ở bước ${step}.`,
      defaultLevel: 'B',
      enforce: ['J'],
    };
  });
}

let cachedRegistry: RegistryRuleEntry[] | null = null;

/** Trích xuất trực tiếp toàn bộ danh sách rule đang chạy trong code của tất cả các module. */
export function getRuleRegistry(): RegistryRuleEntry[] {
  if (cachedRegistry) return cachedRegistry;
  const raw: RegistryRuleEntry[] = [
    ...collectFromRules('keyword_research', 'preflight', kwPreflightRules),
    ...collectFromRules('keyword_research', 'expand', expandRules),
    ...collectFromRules('keyword_research', 'filter', filterRules),
    ...collectFromRules('keyword_research', 'group', groupRules),
    ...collectFromRules('keyword_research', 'cluster_pair', pairRules),
    ...collectFromRules('keyword_research', 'cluster_name', nameRules),
    ...collectFromRules(
      'competitor_research',
      'preflight',
      competitorPreflightRules,
    ),
    ...collectFromRules('competitor_research', 'classify', classifyRules),
    ...collectFromRules('competitor_research', 'review', reviewRules),
    ...collectFromRules(
      'competitor_research',
      'outline',
      referenceOutlineRules,
    ),
    ...collectFromRules('outline', 'outline', outlineRules),
    ...collectFromRules('outline', 'brief', briefRules),
    ...collectFromRules('article', 'surface', surfaceRules),
    ...collectFromRules('article', 'style', styleRules),
    ...collectFromRules('article', 'structure', structureRules),
    ...collectFromRules('article', 'source', sourceRules),
    ...collectFromRules('export_edit', 'edit', editRules),
    ...collectFromRules('export_edit', 'export', htmlRules),
    ...collectJudgeRules('outline', OUTLINE_JUDGE_IDS),
    ...collectJudgeRules('article', ARTICLE_JUDGE_IDS),
  ];

  // Deduplicate by composite key just in case
  const seen = new Set<string>();
  cachedRegistry = raw.filter((entry) => {
    if (seen.has(entry.key)) return false;
    seen.add(entry.key);
    return true;
  });
  return cachedRegistry;
}
