import { z } from 'zod';
import type { Finding, Level } from '../engine/types';
import type { SourceRecord } from '../outline/outline.type';
import { nfc } from '../text/normalize';

/** Rules a separate AI pass checks (spec §8). Some texts add limits and examples the golden samples showed Haiku needs. */
export const JUDGE_RULES: Record<string, { level: Level; text: string }> = {
  'WR-07': {
    level: 'B',
    text: 'Gạch đầu dòng chỉ khi có từ 3 ý song song thật. Bảng chỉ khi so sánh thông số.',
  },
  'WR-23': {
    level: 'B',
    text: 'Không lặp ý giữa các mục: một ý đã nói ở mục này không được nói lại ở mục khác, kể cả diễn đạt khác.',
  },
  'WR-32': {
    level: 'B',
    text: 'Câu đầu của mục không được lặp lại heading của mục, kể cả đổi vài chữ. Ví dụ vi phạm: heading "Phân loại X", câu đầu "X được phân loại thành…"; heading "Thông số của X", câu đầu "Thông số của X gồm…". Có thêm dữ kiện phía sau vẫn vi phạm.',
  },
  'WR-38': {
    level: 'B',
    text: 'Không khoảng giả: "từ A đến Z", "từ … cho đến …" khi hai đầu không phải một khoảng thật. Khoảng số, cỡ, khổ, độ dài (từ 100 đến 300 yard, các cỡ từ 15 cm đến 40 cm) là khoảng thật. Chỉ vi phạm khi hai đầu là hai thứ khác loại, không nằm trên một thang.',
  },
  'WR-51': {
    level: 'B',
    text: 'Giọng văn gần với bài mẫu trong nguồn: độ dài câu, cách xưng hô, mức trang trọng. Chỉ so giọng, không lấy dữ kiện từ bài mẫu.',
  },
  'OL-02': {
    level: 'B',
    text: 'Title không giật tít, không gây tò mò rỗng, không hứa điều dàn ý không có. Title mô tả đúng chủ đề thì đạt, dù chung.',
  },
  'OL-05': {
    level: 'B',
    text: 'Thứ tự H2 theo intent. Informational: định nghĩa, rồi phân loại và đặc điểm, rồi cách dùng và cách chọn. Commercial: tiêu chí chọn, rồi so sánh, rồi gợi ý theo nhu cầu. Transactional: thông số, rồi quy cách đóng gói, rồi cách đặt hàng. Chỉ vi phạm khi thứ tự bị đảo. Gộp hai bước vào một mục không tính.',
  },
  'OL-06': {
    level: 'B',
    text: 'Mục đầu trả lời thẳng câu hỏi chính của từ khóa, trong 40 đến 60 từ đầu của mục (với dàn ý: mục tiêu của mục đầu là trả lời thẳng câu hỏi đó). Chỉ xét mục H2 đầu tiên: mở bằng bối cảnh, tầm quan trọng hay thực trạng là vi phạm, dù mục sau có trả lời.',
  },
  'OL-09': {
    level: 'B',
    text: 'Không có hai mục trùng ý.',
  },
  'OL-11': {
    level: 'B',
    text: 'Không có mục kết luận chung chung. Mục cuối phải có giá trị riêng, ví dụ checklist chọn mua. Mục "Kết luận", "Tổng kết", "Lời kết" hay mục chỉ tóm tắt, khuyên chung là vi phạm. Mục cuối có nội dung cụ thể bất kỳ (cách bảo quản, cách tính, thao tác) là đạt.',
  },
  'OL-12': {
    level: 'B',
    text: 'Heading cụ thể, đọc heading là biết mục nói gì. Heading chung chung kiểu "Thông tin thêm", "Một số lưu ý" là vi phạm.',
  },
  'OL-18': {
    level: 'B',
    text: 'Không dùng heading mồi gây tò mò, trừ khi mục đó thật sự là danh sách có nguồn. Mồi là giấu đáp án hoặc hứa điều bất ngờ ("bí mật", "sự thật ít ai biết", "sai lầm chết người", "điều gì xảy ra nếu", "lý do 90%…"). Heading nói rõ chủ đề ("Cách…", "Vì sao shop hay chọn…", "3 lỗi khi chọn…", "Tác hại khi…") không phải mồi.',
  },
  'OL-22': {
    level: 'B',
    text: 'Khung bài đúng kiểu bài: trang sản phẩm không thành bài blog dài, blog không thành trang bán hàng.',
  },
  'WR-10': {
    level: 'B',
    text: '"Không chỉ… mà còn", "không phải X mà là Y" chỉ được dùng khi vế phủ định sửa một hiểu lầm có nguồn.',
  },
  'WR-11': {
    level: 'B',
    text: 'Không liệt kê đủ 3 tính từ hay 3 ý theo thói quen. Số ý liệt kê bằng số ý thật có. Ba tính từ hay ba cụm khen không kèm dữ kiện, ghép cho đủ ba, là vi phạm. Liệt kê ba thông số, loại hay bước có thật thì không.',
  },
  'WR-12': {
    level: 'B',
    text: 'Không mở bài hay mở mục bằng bối cảnh vĩ mô, không khí hay câu hỏi tu từ.',
  },
  'WR-15': {
    level: 'B',
    text: 'Mỗi mục có ít nhất 1 chi tiết cụ thể từ nguồn (thông số, tình huống khách hay gặp, mẹo dùng).',
  },
  'WR-21': {
    level: 'H',
    text: 'Không có tình huống, lời khách, trải nghiệm, thử nghiệm bịa ra nếu tài liệu nguồn không có. Mọi lời kể về một người, khách hàng, đội hay kho (tên, phản hồi, kết quả dùng thử, số đo) mà nguồn không ghi đều là vi phạm, dù nghe hợp lý.',
  },
  'WR-22': {
    level: 'B',
    text: 'Câu chứa dữ kiện phải đúng với nguồn. Nguồn không nói điều đó là vi phạm.',
  },
  'WR-26': {
    level: 'B',
    text: 'Không ước đoán thay dữ liệu ("thường khoảng", "có thể lên tới", "ước tính") khi nguồn không có con số đó.',
  },
  'WR-28': {
    level: 'B',
    text: 'Không so sánh với sản phẩm cùng loại của công ty khác, kể cả không nêu tên. So sánh giữa các loại hàng thì được. So với "đơn vị khác", "nhà cung cấp khác", "chỗ khác" là vi phạm.',
  },
  'WR-36': {
    level: 'B',
    text: 'Không đính đuôi giả sâu sắc sau câu ("…, góp phần nâng cao…", "…, mang lại hiệu quả…") khi phần đuôi không có dữ kiện.',
  },
  'WR-37': {
    level: 'B',
    text: '"Chất lượng cao", "uy tín", "đa dạng", "giá tốt", "hiệu quả"… chỉ được dùng khi cùng câu có dữ kiện từ nguồn.',
  },
  'WR-40': {
    level: 'B',
    text: 'Không đổi từ đồng nghĩa cho đỡ lặp. Gọi một thứ bằng một tên trong cả bài. Chỉ vi phạm khi một vật bị gọi bằng danh từ khác (thùng carton thành kiện giấy, băng keo thành băng dính). Thêm hay bớt loại từ và phần mô tả (băng keo, cuộn băng keo; hộp carton, hộp) không tính.',
  },
  'WR-42': {
    level: 'B',
    text: 'Không câu rút bài học hay giải thích ý nghĩa ở cuối mục hoặc cuối bài.',
  },
  'WR-43': {
    level: 'B',
    text: 'Không đoạn kết thừa: bỏ đoạn cuối mà không mất dữ kiện nào là vi phạm. Tóm lại, chúc, hy vọng, khen chung, lời khuyên chung hay lợi ích mơ hồ không phải dữ kiện. Dữ kiện là thông số, thao tác, điều kiện hoặc cách liên hệ cụ thể.',
  },
  'WR-44': {
    level: 'B',
    text: 'Không dòng chốt một câu lặp lại ý vừa nói ("Điều này rất quan trọng."). Câu đứng sau một dữ kiện chỉ để đánh giá hay khen dữ kiện đó mà không thêm thông tin mới là vi phạm, dù ngắn và nằm cùng đoạn.',
  },
  'WR-46': {
    level: 'B',
    text: 'Không tranh luận với không ai ("Nhiều người nghĩ rằng… nhưng thực tế…") trừ khi hiểu lầm có nguồn. Mẫu "nhiều người/một số người nghĩ, cho rằng… nhưng thực tế…" là vi phạm khi nguồn không ghi hiểu lầm đó, dù vế sau đúng.',
  },
  'WR-47': {
    level: 'B',
    text: 'Không giải thích lại điều heading hoặc mục trước đã nói.',
  },
  'G-04': {
    level: 'B',
    text: 'Lý do của quyết định phải dẫn dữ kiện cụ thể, không chung chung kiểu "vì phù hợp".',
  },
  'G-17': {
    level: 'B',
    text: 'Tên sản phẩm và thuật ngữ phải khớp catalog, không đổi tên (màng co khác màng PE quấn).',
  },
};

/** Judge rules run on a written article. WR-51 runs separately, only with a voice sample. */
export const ARTICLE_JUDGE_IDS = [
  ...Object.keys(JUDGE_RULES).filter(
    (id) => id.startsWith('WR') && id !== 'WR-51',
  ),
  'OL-06',
  'G-17',
];
export const OUTLINE_JUDGE_IDS = Object.keys(JUDGE_RULES).filter((id) =>
  id.startsWith('OL'),
);

// The first 20 words of a quote, spacing untouched, so it can still be found in the text.
const HEAD = /^(?:\S+\s+){19}\S+/;
const judgeSchema = z.object({
  findings: z.array(
    z.object({
      ruleId: z.string(),
      quote: z.string(),
      message: z.string(),
      // Asked after the reason: the model sometimes lists a passage and concludes it is fine.
      violates: z.boolean(),
    }),
  ),
});

type AiCaller = {
  call<T>(o: {
    task: string;
    tier: 'judge';
    promptFile: string;
    vars: Record<string, string>;
    schema: z.ZodType<T>;
    temperature: number;
    maxOutputTokens?: number;
    ruleSetVersion?: string;
  }): Promise<T>;
};

/** Separate AI pass. A finding counts only if its quote really is in the text (spec §3). */
export async function judge(
  ai: AiCaller,
  ruleIds: string[],
  text: string,
  sources: SourceRecord[],
  ruleSetVersion: string,
): Promise<Finding[]> {
  const unknown = ruleIds.filter((id) => !JUDGE_RULES[id]);
  if (unknown.length)
    throw new Error(`Rule judge không tồn tại: ${unknown.join(', ')}`);
  if (ruleIds.length === 0) return [];

  try {
    const out = await ai.call({
      task: 'judge',
      tier: 'judge',
      promptFile: 'judge.md',
      vars: {
        luat: ruleIds.map((id) => `${id}: ${JUDGE_RULES[id].text}`).join('\n'),
        bai_viet: text,
        nguon:
          sources.map((s) => `[${s.id}] ${s.text}`).join('\n') ||
          '(không có nguồn)',
      },
      schema: judgeSchema,
      temperature: 0,
      maxOutputTokens: 3000,
      ruleSetVersion,
    });
    const haystack = nfc(text);
    return (
      out.findings
        .filter((f) => f.violates && ruleIds.includes(f.ruleId))
        .filter((f) => f.quote.trim() && haystack.includes(nfc(f.quote.trim())))
        // Models quote whole sentences: cut them down instead of losing the finding.
        .map((f) => ({
          ruleId: f.ruleId,
          level: JUDGE_RULES[f.ruleId].level,
          quote: HEAD.exec(f.quote.trim())?.[0] ?? f.quote.trim(),
          message: f.message,
        }))
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return ruleIds.map((id) => ({
      ruleId: id,
      level: JUDGE_RULES[id].level === 'H' ? 'H' : 'B',
      message: `CHECK_ERROR: ${reason}`,
    }));
  }
}
