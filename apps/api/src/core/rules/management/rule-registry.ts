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
import { onpageRules } from '../article/onpage.rules';
import { sourceRules } from '../article/source.rules';
import { structureRules } from '../article/structure.rules';
import { styleRules } from '../article/style.rules';
import { surfaceRules } from '../article/surface.rules';
import { voiceRules } from '../article/voice.rules';
import { editRules } from '../edit/edit.rules';
import type { Rule } from '../engine/types';
import { htmlRules } from '../export/html.rules';
import {
  ARTICLE_JUDGE_IDS,
  JUDGE_RULES,
  OUTLINE_JUDGE_IDS,
} from '../judge/judge';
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
  // General rules. G-01, G-04, G-14, G-17 are shared with the research
  // modules, so their titles must fit both sides.
  'G-01': {
    title: 'Giá, cam kết, chứng nhận phải có trong dữ liệu cho phép',
    description:
      'Không tự bịa giá, cam kết giao hàng, bảo hành hay chứng nhận: bên viết chỉ được dùng khi có trong "Thông tin của Hupuna cho bài này", bên nghiên cứu chỉ được dùng khi có trong catalog.',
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
    title: 'Không mất heading người dùng đã sửa',
    description:
      'Heading do người dùng viết hoặc sửa phải còn nguyên trong dàn ý mới; mất heading là lỗi chặn.',
  },
  'G-09': {
    title: 'Không nhắc tên đối thủ cạnh tranh',
    description:
      'Chặn nhắc trực tiếp tên thương hiệu đối thủ trong dàn ý hoặc bài viết.',
  },
  'G-11': {
    title: 'Câu phải có dấu tiếng Việt',
    description:
      'Câu dài mà không chứa dấu tiếng Việt nào là dấu hiệu chữ rác hoặc máy dịch.',
  },
  'G-14': {
    title: 'Bám sát phạm vi đầu vào',
    description:
      'AI chỉ được đánh giá/gợi ý trên đúng ID hoặc từ khóa nằm trong danh sách đầu vào.',
  },
  'G-16': {
    title: 'Không để lộ số điện thoại, email trong thân bài',
    description:
      'Chặn số điện thoại hoặc email trong bài viết, trừ kênh liên hệ có trong thông tin công ty.',
  },
  'G-17': {
    title: 'Tính nhất quán thuật ngữ',
    description:
      'Dùng thống nhất tên sản phẩm, đơn vị đo và xưng hô xuyên suốt bài.',
  },
  'G-19': {
    title: 'Hạn chế chêm tiếng Anh',
    description:
      'Ưu tiên tiếng Việt tự nhiên, không chêm từ tiếng Anh tùy tiện (giải thích trong ngoặc vẫn được).',
  },
  'G-20': {
    title: 'Không lộ thuật ngữ nội bộ',
    description:
      'Thuật ngữ nội bộ (giá nhập, giá vốn, chiết khấu, cách nói về nguồn…) không được xuất hiện trong bài công khai.',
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
    title: 'URL nguồn dàn ý phải thuộc trang đã đọc',
    description:
      'Mỗi mục trong dàn ý tham khảo chỉ được gắn evidenceUrls nằm trong danh sách trang đối thủ đã crawl, không bịa URL ngoài.',
  },
  'CO-05': {
    title: 'Không bịa candidateId trong dàn ý tham khảo',
    description:
      'Chặn dàn ý gán candidateId không tồn tại trong danh sách từ khóa ứng viên đã trích xuất của lượt chạy.',
  },
  'CO-06': {
    title: 'Đủ tối thiểu 3 trang đối thủ trước khi gán mục bắt buộc',
    description:
      'Khi chỉ đọc được dưới 3 trang đối thủ, cảnh báo ở bước preflight và không cho phép gán mục nhóm "mandatory" trong dàn ý tham khảo.',
  },
  'CO-07': {
    title: 'Không đưa từ khóa gắn địa điểm cục bộ',
    description:
      'Chặn từ khóa đề xuất gắn tên tỉnh/thành phố/quận/huyện (TPHCM, Hà Nội, Bình Chánh, Cần Giờ, Nhà Bè, Quận 1–12…) khi từ khóa gốc không yêu cầu địa điểm đó.',
  },
  'CO-08': {
    title: 'Không duyệt từ khóa lệch dòng sản phẩm đối lập',
    description:
      'Chặn AI đánh giá "fit" cho từ khóa thuộc dòng bao bì khác (ví dụ hộp nắp rời, hộp âm dương, hộp giấy cứng khi đang tìm hộp xé mở nhanh) mà không nhắc đặc trưng của từ khóa gốc.',
  },
  // Outline (code)
  'OL-01': {
    title: 'Title 50–60 ký tự, mở đầu bằng từ khóa chính',
    description:
      'Ưu tiên tiêu đề rõ nghĩa. Độ dài 50–60 ký tự và vị trí từ khóa là gợi ý cho từng phương án.',
  },
  'OL-02': {
    title: 'Tránh title câu view / giật tít',
    description:
      'Title không viết hoa toàn bộ, không emoji, không ghi năm, không dùng từ tuyệt đối.',
  },
  'OL-03': {
    title: 'Meta 120–160 ký tự, có từ khóa chính',
    description:
      'Gợi ý mô tả dài 120–160 ký tự, có từ khóa chính và nêu rõ lợi ích của bài.',
  },
  'OL-04': {
    title: 'Thứ bậc H2 và H3',
    description:
      'Bắt đầu bằng H2. Số mục tùy nội dung và có thể dùng một H3 khi cần.',
  },
  'OL-05': {
    title: 'Thứ tự mục theo ý định tìm kiếm',
    description:
      'Mục H2 sắp theo intent: informational đi từ định nghĩa đến cách chọn, transactional đi từ thông số đến đặt hàng. Bài nhiều intent chia khối thì xét trong từng khối; trộn đều thì không xét thứ tự.',
  },
  'OL-06': {
    title: 'Mục đầu trả lời thẳng câu hỏi chính',
    description:
      'Mục H2 đầu tiên phải trả lời câu hỏi của từ khóa trong 40 đến 60 từ đầu, không mở bằng bối cảnh.',
  },
  'OL-07': {
    title: 'Ý bắt buộc từ đối thủ được gán vào mục',
    description:
      'Mỗi ý bắt buộc (Y1, Y2…) phải được một mục covers; chỉ gợi ý, không chặn.',
  },
  'OL-08': {
    title: 'Nên có ít nhất 1 mục khác biệt',
    description:
      'Dàn ý nên có một mục đối thủ không có (differentiator); chỉ gợi ý, không còn điều kiện nguồn nội bộ.',
  },
  'OL-09': {
    title: 'Không có hai mục trùng ý',
    description: 'Hai mục trong dàn ý không được trùng nhau về ý.',
  },
  'OL-10': {
    title: 'FAQ vừa đủ, không trùng heading',
    description:
      'Chỉ cảnh báo: FAQ nên có 3 đến 6 câu và không trùng heading của một mục. PAA chỉ là gợi ý, không bắt buộc.',
  },
  'OL-11': {
    title: 'Mục kết có giá trị riêng',
    description:
      'Heading kết luận phải nêu điều người đọc chốt được, không chỉ ghi "Kết luận"; lời kêu gọi phải đi kèm kênh liên hệ.',
  },
  'OL-12': {
    title: 'Heading cụ thể, không chung chung',
    description:
      'Không mở heading bằng các cụm rỗng như "Tìm hiểu về", "Tất tần tật".',
  },
  'OL-13': {
    title: 'Heading sạch, tránh lặp từ khóa chính ở mọi H2',
    description:
      'Heading không emoji hoặc ký hiệu. Khi có từ 3 H2 trở lên, ít nhất một H2 gọi tên khác.',
  },
  'OL-14': {
    title: 'Mục đủ angle, ý phải nói và độ dài dự kiến',
    description:
      'Mỗi mục có angle (câu trả lời cho người đọc), từ 2 ý mustCover và targetWords lớn hơn 0.',
  },
  'OL-15': {
    title: 'Từ khóa phụ không gán trúng hai mục',
    description: 'Một từ khóa phụ chỉ được giao cho đúng một mục.',
  },
  'OL-16': {
    title: 'Độ dài dự kiến so với bài đối thủ',
    description:
      'Tổng số từ dự kiến so với trung vị bài top (±20%); chỉ gợi ý, độ dài người dùng chọn luôn thắng.',
  },
  'OL-17': {
    title: 'Heading viết hoa kiểu câu',
    description:
      'Không viết hoa từng chữ đầu (Title Case); giữ nguyên tên riêng (Hupuna, Việt Nam…).',
  },
  'OL-18': {
    title: 'Heading không mồi; Top N phải có kế hoạch',
    description:
      'Không heading giật tít giấu đáp án; heading "Top N" phải có mustCover hoặc needsData.',
  },
  'OL-19': {
    title: 'Slug chuẩn SEO',
    description:
      'Slug chỉ dùng chữ thường không dấu, nối bằng dấu gạch ngang, chứa từ khóa chính, dưới 60 ký tự.',
  },
  'OL-20': {
    title: 'Từ khóa chính đã dùng ở trang khác',
    description:
      'Cảnh báo cannibalization khi từ khóa chính đã được trang khác của công ty dùng.',
  },
  'OL-22': {
    title: 'Khung bài đúng kiểu trang',
    description:
      'Trang sản phẩm không thành bài blog dài, blog không thành trang bán hàng.',
  },
  'OL-23': {
    title: 'Thực thể phải được mục nào đó phủ',
    description:
      'Mỗi thực thể trong entities phải nằm trong mustCover, terms hay heading của ít nhất một mục.',
  },
  'OL-25': {
    title: 'Hai mục không cùng phải nói một ý',
    description:
      'Chỉ cảnh báo: hai mục có ý "phải nói" trùng nhau thì bài sẽ lặp; mỗi ý chỉ để ở một mục.',
  },
  'OL-26': {
    title: 'Meta không dùng câu sáo',
    description:
      'Chỉ cảnh báo: meta dùng "khám phá ngay", "tìm hiểu thêm", "click ngay", "xem ngay"... thay cho thông tin cụ thể.',
  },
  'OL-28': {
    title: 'Heading không hứa dữ liệu không có',
    description:
      'Chỉ cảnh báo, AI tự sửa: đổi heading nếu mục thiếu dữ liệu đã hứa.',
  },
  'OL-29': {
    title: 'Mục so sánh có tiêu chí đo được',
    description:
      'Cảnh báo khi mục so sánh thiếu tiêu chí đo được trong phần phải nói và cụm liên quan.',
  },
  'OL-27': {
    title: 'Mục theo đúng các ý định đã chọn',
    description:
      'Chỉ cảnh báo, chỉ khi bài có từ hai ý định: ý định nào cũng có mục, mục không mang ý định lạ; bố cục chia khối thì khối đầu là ý định chính và các mục cùng ý định đứng liền nhau.',
  },
  'OL-24': {
    title: 'Từ khóa dài đầu bộ nên được giao cho mục',
    description:
      '5 từ khóa dài đứng đầu bộ (theo lượt tìm, rồi PAA) chưa giao cho mục nào sẽ được nhắc; AI được bỏ từ lệch intent.',
  },
  // Article Writing (code)
  'WR-01': {
    title: 'Heading bài phải khớp dàn ý đã duyệt',
    description:
      'Tên, cấp và thứ tự các heading của bài phải giống hệt dàn ý đã duyệt.',
  },
  'WR-03': {
    title: 'Độ dài mục trong ±40% dự kiến',
    description:
      'Mục không nên ngắn hơn 60% hay dài hơn 140% số từ dự kiến; chỉ gợi ý.',
  },
  'WR-04': {
    title: 'Không emoji, ký hiệu trang trí, đường kẻ',
    description:
      'Bài viết không dùng emoji, ký hiệu trang trí hoặc đường kẻ ngang chia phần.',
  },
  'WR-05': {
    title: 'Không nói về chính bài viết',
    description:
      'Không câu kiểu "trong bài viết này", "dưới đây là", "mục lục" trong nội dung công khai.',
  },
  'WR-06': {
    title: 'In đậm tối đa 1 cụm mỗi đoạn',
    description:
      'Mỗi đoạn chỉ in đậm một cụm; không mở gạch đầu dòng bằng nhãn in đậm.',
  },
  'WR-07': {
    title: 'Danh sách chỉ khi có từ 3 ý',
    description:
      'Danh sách dưới 3 ý nên viết thành câu; bảng chỉ dùng khi so sánh thông số.',
  },
  'WR-08': {
    title: 'Không cụm sáo rỗng',
    description:
      'Không dùng các cụm khuôn mẫu AI ("trong thời đại ngày nay", "hãy cùng tìm hiểu", "tóm lại"…).',
  },
  'WR-09': {
    title: 'Không dùng gạch ngang để chêm ý',
    description:
      'Không dùng — hoặc – để chêm ý phụ giữa câu; mã sản phẩm có gạch ngang vẫn được.',
  },
  'WR-10': {
    title: 'Cấu trúc đối lập dùng tối đa 2 lần',
    description:
      '"Không chỉ… mà còn", "không phải X mà là Y" chỉ được dùng tối đa hai lần trong bài.',
  },
  'WR-11': {
    title: 'Liệt kê đúng số ý thật',
    description:
      'Không ghép cho đủ bộ ba tính từ hay ba ý; số ý liệt kê phải là số ý thật có.',
  },
  'WR-12': {
    title: 'Không mở bằng câu hỏi',
    description:
      'Không mở bài hoặc mở mục bằng câu hỏi tu từ; không mở bằng bối cảnh vĩ mô.',
  },
  'WR-14': {
    title: 'Không từ tuyệt đối khi không có chứng minh',
    description:
      'Chỉ dùng từ trong danh sách superlatives (tốt nhất, số 1, hàng đầu…) khi có chứng minh; chỉ gợi ý.',
  },
  'WR-16': {
    title: 'Xưng Hupuna, gọi bạn',
    description:
      'Không xưng "chúng tôi", "quý khách"; xưng Hupuna và gọi người đọc là bạn.',
  },
  'WR-17': {
    title: 'Từ khóa chính ở 100 từ đầu và đoạn cuối',
    description:
      'Gợi ý nhắc từ khóa ở đầu và cuối bài khi phù hợp với câu văn.',
  },
  'WR-18': {
    title: 'Đoạn trùng dài với bài đối thủ',
    description:
      'Yêu cầu kiểm tra khi có ít nhất 16 từ liên tiếp trùng với nội dung đối thủ đã đọc.',
  },
  'WR-19': {
    title: 'Phần không sửa phải giữ nguyên',
    description:
      'Khi chỉnh sửa cục bộ một đoạn, biên tập không được thêm số liệu, đổi heading hay phình bài.',
  },
  'WR-21': {
    title: 'Chuyện khách, thử nghiệm phải có trong thông tin',
    description:
      'Chuyện khách hàng, trải nghiệm, thử nghiệm chỉ được viết khi có trong thông tin Hupuna hoặc catalog.',
  },
  'WR-23': {
    title: 'Không lặp ý giữa các mục',
    description:
      'Một ý đã nói ở mục này không được nói lại ở mục khác, kể cả diễn đạt khác.',
  },
  'WR-24': {
    title: 'Không còn chỗ [CẦN BỔ SUNG]',
    description:
      'Chặn duyệt khi bài còn chỗ cần người dùng điền ([CẦN BỔ SUNG: giá…]).',
  },
  'WR-26': {
    title: 'Ước đoán phải có trong thông tin',
    description:
      '"Thường khoảng", "có thể lên tới"… chỉ được dùng khi số đó có trong thông tin Hupuna hoặc catalog.',
  },
  'WR-27': {
    title: 'Không viện dẫn mơ hồ',
    description:
      'Không dùng "theo các chuyên gia", "nhiều nghiên cứu" khi không dẫn được nguồn cụ thể.',
  },
  'WR-28': {
    title: 'Không so sánh với đơn vị khác',
    description:
      'Không so sánh hạ bệ sản phẩm của công ty khác, kể cả không nêu tên.',
  },
  'WR-29': {
    title: 'Tuyên bố an toàn phải có trong thông tin',
    description:
      'Tuyên bố an toàn, y tế, môi trường chỉ được viết khi có trong thông tin Hupuna hoặc catalog.',
  },
  'WR-31': {
    title: 'Đường dẫn viết trực tiếp trong bài',
    description:
      'Gợi ý gắn đường dẫn vào cụm từ có nghĩa. Email do quy tắc liên hệ kiểm tra riêng.',
  },
  'WR-32': {
    title: 'Câu đầu mục không lặp heading',
    description:
      'Câu đầu của mục không được lặp lại heading của mục, kể cả đổi vài chữ.',
  },
  'WR-34': {
    title: 'Từ nối mở câu không lặp',
    description:
      'Một từ nối chỉ mở câu một lần; hai câu liền không cùng mở bằng từ nối.',
  },
  'WR-35': {
    title: 'Không né "là/có" bằng cụm dài',
    description:
      'Không thay "X là Y" bằng các cụm rập khuôn "đóng vai trò là", "tự hào là"…',
  },
  'WR-36': {
    title: 'Không đính đuôi giả sâu sắc',
    description:
      'Không thêm vế "góp phần nâng cao…" sau câu khi phần đuôi không có dữ kiện.',
  },
  'WR-38': {
    title: 'Không khoảng giả',
    description:
      '"Từ A đến Z" chỉ khi hai đầu thật sự nằm trên một thang (cỡ, khổ, độ dài).',
  },
  'WR-40': {
    title: 'Một thứ gọi bằng một tên',
    description:
      'Không đổi từ đồng nghĩa cho đỡ lặp (thùng carton không thành kiện giấy).',
  },
  'WR-41': {
    title: 'Không dư âm chatbot',
    description:
      'Không câu kiểu "Chắc chắn rồi!", "Rất vui được giúp bạn" còn sót lại trong bài.',
  },
  'WR-42': {
    title: 'Không rút bài học ở cuối mục',
    description: 'Không câu kết rút ra bài học hay giải thích ý nghĩa.',
  },
  'WR-43': {
    title: 'Không đoạn kết thừa',
    description:
      'Đoạn cuối phải mang dữ kiện; bỏ đi mà không mất gì là đoạn thừa.',
  },
  'WR-44': {
    title: 'Không dòng chốt lặp ý',
    description:
      'Không câu "Điều này rất quan trọng" chỉ đánh giá lại dữ kiện vừa nêu.',
  },
  'WR-45': {
    title: 'Không câu triết lý sáo rỗng',
    description:
      'Không câu văn triết lý chung chung không mang giá trị thực tế.',
  },
  'WR-46': {
    title: 'Không tranh luận với không ai',
    description:
      'Không mẫu "nhiều người nghĩ… nhưng thực tế…" khi không ai nói vậy.',
  },
  'WR-47': {
    title: 'Không giải thích lại điều đã nói',
    description: 'Không giải thích lại điều heading hoặc mục trước đã nói.',
  },
  'WR-48': {
    title: 'Không phóng đại ý nghĩa',
    description: 'Không thổi phồng vai trò sản phẩm vượt quá thực tế sử dụng.',
  },
  'WR-49': {
    title: 'Mục phải có từ khóa phụ được giao',
    description:
      'Mục nào được giao từ khóa phụ thì phải dùng từ khóa đó trong nội dung.',
  },
  'WR-50': {
    title: 'Không nhồi từ khóa và cụm liên quan',
    description:
      'Bỏ qua bảng. Trong một đoạn, cảnh báo khi từ khóa chính từ 3 âm tiết hoặc cụm khác từ 2 âm tiết lặp quá 2 lần. Cả bài, cảnh báo cụm liên quan và từ khóa dài lặp quá 4 lần nếu chúng không chứa và không nằm trong từ khóa chính.',
  },
  'WR-60': {
    title: 'Giá phải có trong "Thông tin của Hupuna cho bài này"',
    description:
      'Chặn mọi con số tiền (đ, đồng, VNĐ, k, nghìn, triệu, "giá N") không có trong thông tin người dùng cấp.',
  },
  'WR-61': {
    title: 'Tuyên bố về Hupuna phải có trong thông tin',
    description:
      'Chặn câu nói về Hupuna kèm số năm, số khách, kho, nhà máy, chứng nhận hay từ tuyệt đối khi thông tin không nói.',
  },
  'WR-62': {
    title: 'Thông số cần người duyệt kiểm',
    description:
      'Số kèm đơn vị (mm, kg, lớp, gsm…) không có trong catalog tham khảo hay thông tin sẽ được tô vàng để người duyệt kiểm, mỗi số một lần. Bỏ qua "3 lớp", "5 lớp" và phép tính ví dụ.',
  },
  'WR-63': {
    title: 'Không lặp ý giữa các mục (dạng gần trùng)',
    description:
      'Hai câu ở hai mục khác nhau trùng từ 60% bộ ba từ trở lên (không dấu) là lặp ý.',
  },
  'WR-64': {
    title: 'Độ phủ cụm liên quan',
    description:
      'Chỉ nhắc những mục dùng dưới một nửa số cụm liên quan. Xem tổng số cụm đã dùng trong bảng SEO.',
  },
  'WR-66': {
    title: 'Mục mở bằng đoạn trả lời ngắn',
    description:
      'Gợi ý xem lại đoạn mở mục dưới 10 hoặc trên 90 từ. Bỏ qua bảng và danh sách.',
  },
  'WR-67': {
    title: 'Đoạn đọc riêng vẫn hiểu',
    description:
      'Chỉ cảnh báo: đoạn mở bằng "Nó", "Điều này", "Loại này", "Cách này", "Việc này" thì phải gọi lại vật bằng tên.',
  },
  'WR-68': {
    title: 'Không đoạn bọc gió',
    description:
      'Cảnh báo đoạn dài thiếu số, tên riêng, chữ viết tắt hoặc ví dụ. Bỏ qua đoạn đầu mở bài, mục định nghĩa, bảng và danh sách.',
  },
  'WR-65': {
    title: 'Mật độ từ khóa chính 0,5–1,5%',
    description:
      'Đếm như Rank Math: số lần nhắc nguyên cụm chia cho tổng số từ. Chỉ gợi ý khi từ khóa chính có ít nhất 3 âm tiết. Không tính nội dung bảng.',
  },
  'WR-69': {
    title: 'Có ít nhất 3 link nội bộ',
    description:
      'Chỉ cảnh báo: link nội bộ còn hiệu lực (anchor vẫn nằm trong mục) ít hơn 3. Link ngoài không tính.',
  },
  'WR-70': {
    title: 'Mỗi trang đích chỉ link một lần',
    description: 'Chỉ cảnh báo: cùng một URL được link từ hai chỗ trong bài.',
  },
  'WR-71': {
    title: 'Anchor nói được trang đích là gì',
    description:
      'Chỉ cảnh báo: anchor là "tại đây", "xem thêm", "click", "bấm vào đây", "link" hoặc "ở đây".',
  },
  'WR-72': {
    title: 'Đoạn mở đầu trả lời thẳng',
    description: 'Gợi ý xem lại đoạn mở đầu dưới 25 hoặc trên 90 từ.',
  },
  'WR-73': {
    title: 'Không rào đón chồng lớp trong một câu',
    description:
      'Chỉ cảnh báo: một câu chứa nhiều cụm rào đón liền nhau ("có thể nói rằng", "trên thực tế", "có thể", "thường", "khá", "tương đối").',
  },
  'WR-74': {
    title: 'Giọng bán hàng không quá dày',
    description:
      'Chỉ cảnh báo: các cụm bán hàng (vượt trội, mang đến, chất lượng cao…) quá 4 lần mỗi 1.000 từ.',
  },
  'WR-75': {
    title: 'Không lặp cụm từ khắp bài',
    description:
      'Chỉ cảnh báo: từ khóa chính nguyên văn ở quá nửa số đoạn, hoặc một cụm 4–5 từ ở quá 40% số đoạn (bài từ 6 đoạn).',
  },
  'WR-76': {
    title: 'Không treo đuôi câu bằng "giúp/nhằm"',
    description:
      'Chỉ cảnh báo: câu kết bằng ", giúp…", ", nhằm…", ", góp phần…" quá 2 lần mỗi 1.000 từ.',
  },
  'WR-77': {
    title: 'Nhịp câu có ngắn có dài',
    description:
      'Chỉ cảnh báo: mục từ 5 câu mà độ dài câu gần như đều nhau (lệch dưới 4 từ) hoặc không có câu nào từ 10 từ trở xuống.',
  },
  'WR-80': {
    title: 'Số liệu nằm trong khoảng hợp lý',
    description:
      'Chỉ cảnh báo, AI tự sửa: kiểm tra lại thông số nằm ngoài khoảng thường gặp.',
  },
  'WR-81': {
    title: 'Không định nghĩa vòng tròn',
    description:
      'Chỉ cảnh báo, AI tự sửa: nêu đặc điểm hoặc công dụng cụ thể thay vì nhắc lại từ khóa.',
  },
  'WR-78': {
    title: 'Không kể chuyện nguồn với người đọc',
    description:
      'Chỉ cảnh báo: câu như "một tài liệu ghi", "chưa được xác nhận"; thiếu dữ liệu thì ghi [CẦN BỔ SUNG].',
  },
  'WR-83': {
    title: 'Không viết câu chỉ để dẫn link',
    description:
      'Cảnh báo khi câu mời đọc hoặc tham khảo đứng một mình thành đoạn.',
  },
  'WR-84': {
    title: 'FAQ bổ sung thông tin mới',
    description:
      'Cảnh báo khi ít nhất một nửa cụm bốn từ trong câu trả lời hoặc câu trả lời trực tiếp đầu tiên lặp lại thân bài.',
  },
  'WR-85': {
    title: 'Tỷ lệ phần trăm cần người duyệt kiểm',
    description:
      'Số phần trăm hoặc khoảng phần trăm (như 150–200%) không có trong catalog tham khảo hay thông tin sẽ được tô vàng để người duyệt kiểm.',
  },
  'WR-86': {
    title: 'Ngưỡng số lượng tính theo hộp chỉ dành cho bài về hộp',
    description:
      'Chặn câu có ngưỡng như "từ 300 hộp" khi từ khóa chính và tiêu đề không nói về hộp, thùng hay carton. Chính sách đặt hộp theo kích thước không áp dụng cho màng, băng keo hay túi.',
  },
  'WR-87': {
    title: 'Không lọt nhãn phiếu giao việc vào bài',
    description:
      'Chặn đoạn mở bằng "Mục cha:", "Phải nói:", "Mục này trả lời:"… là chữ của tool giao việc cho AI.',
  },
  'WR-88': {
    title: 'Mục phải nói đủ ý đã giao',
    description:
      'Ý "phải nói" của dàn ý (gồm ý bắt buộc rút từ đối thủ) chưa thấy trong mục, đo theo từ có nghĩa của ý.',
  },
  'WR-89': {
    title: 'Title, meta, slug và heading của bài theo Rank Math',
    description:
      'Title 50–60 ký tự có từ khóa ở nửa đầu, meta 120–160 ký tự có từ khóa, slug tối đa 75 ký tự có từ khóa, ít nhất một H2/H3 có từ khóa. Kiểm lại sau khi người dùng sửa.',
  },
  'WR-90': {
    title: 'Thông số dài × rộng × cao chỉ dành cho hộp, thùng',
    description:
      'Bài về băng dính, màng hay xốp mà khuyên chuẩn bị kích thước D×R×C là lời khuyên lạc loại hàng.',
  },
  'WR-91': {
    title: 'Đoạn văn tối đa 120 từ',
    description:
      'Ngưỡng đoạn ngắn của Rank Math; bảng và danh sách không tính.',
  },
  'WR-92': {
    title: 'Tiêu chuẩn, quy định cần người duyệt kiểm',
    description:
      'Mỗi mã như QCVN, TCVN, ISO, Nghị định được nêu một lần để người duyệt xem còn hiệu lực và đúng loại hàng không, kèm ghi chú mã đó có trong nguồn đã đọc hay chưa.',
  },
  // Edit & Export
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
    key: 'salesPhrases',
    label: 'Cụm bán hàng (giới hạn mật độ)',
    description:
      'Được dùng như trang top của Hupuna, tối đa 4 lần mỗi 1.000 từ.',
  },
  {
    key: 'sourceTalk',
    label: 'Kể chuyện nguồn',
    description:
      'Câu giải thích nguồn tài liệu cho người đọc (một tài liệu ghi…).',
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
    key: 'vagueAuthority',
    label: 'Viện dẫn mơ hồ',
    description:
      'Cụm dẫn nguồn không cụ thể (theo chuyên gia, nhiều nghiên cứu...).',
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
    label: 'Tự nói về bài viết',
    description:
      'Cách nói "trong bài viết này", "mục lục" không thuộc nội dung.',
  },
  {
    key: 'competitors',
    label: 'Tên đối thủ cạnh tranh',
    description: 'Danh sách tên thương hiệu đối thủ cần chặn nhắc trong bài.',
  },
  {
    key: 'commitments',
    label: 'Cam kết vượt chính sách',
    description:
      'Các lời hứa bảo hành, đổi trả, miễn phí, giao hàng... chỉ được dùng khi có trong thông tin Hupuna.',
  },
  {
    key: 'safetyClaims',
    label: 'Khẳng định an toàn/chứng nhận',
    description:
      'Tuyên bố về an toàn/tiêu chuẩn cần có trong thông tin hay catalog.',
  },
  {
    key: 'storyClaims',
    label: 'Bịa chuyện / trải nghiệm giả',
    description:
      'Cụm từ kể chuyện khách hàng không có trong thông tin hay catalog.',
  },
  {
    key: 'estimates',
    label: 'Ước lượng không căn cứ',
    description: 'Cụm ước chừng số liệu chỉ được dùng khi thông tin có số đó.',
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
    description: 'Thuật ngữ nội bộ không nên đưa ra bài công khai (G-20).',
  },
  {
    key: 'baitHeadings',
    label: 'Tiêu đề câu view / giật tít',
    description: 'Cụm từ giật tít không phù hợp chuẩn B2B.',
  },
  {
    key: 'genericEndings',
    label: 'Heading kết bài chung chung',
    description:
      'Chữ mở đầu heading kết bài. Sau chữ này phải có nội dung cụ thể, ví dụ "Kết luận: chọn mã thùng theo hàng".',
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
      defaultLevel: JUDGE_RULES[id]?.level ?? 'B',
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
    ...collectFromRules('article', 'voice', voiceRules),
    ...collectFromRules('article', 'onpage', onpageRules),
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
