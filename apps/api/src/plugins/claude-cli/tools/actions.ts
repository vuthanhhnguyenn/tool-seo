import {
  AddCompetitorDomainSchema,
  AddManualCandidatesSchema,
  AddPipelineItemSchema,
  ArticleCreateSchema,
  ArticleFactsSchema,
  ArticleKeywordSchema,
  ArticleProductsSchema,
  ArticleStatusSchema,
  ArticleTypeBodySchema,
  CandidateBulkDecisionSchema,
  CandidateEditSchema,
  CandidateListQuerySchema,
  ClusterEditSchema,
  CompanyInfoSchema,
  CreateCompetitorRunSchema,
  CreateDirectCompetitorRunSchema,
  CreatePipelineSchema,
  CreateRunSchema,
  CreateWpSiteSchema,
  DraftDocSchema,
  DraftLinkSchema,
  ImageIdeaSchema,
  KeywordEditsSchema,
  MapRequestSchema,
  OutlineDocSchema,
  PageClassificationEditSchema,
  PatchClusterTargetSchema,
  RerunCompetitorAnalysisSchema,
  RerunSchema,
  RuleStressTestRequestSchema,
  ResetRuleOverrideSchema,
  RollbackRuleAuditSchema,
  SelectCompetitorPagesSchema,
  SkipRequestSchema,
  StartReviewSchema,
  UpdatePhraseGroupSchema,
  UpdatePipelineItemSchema,
  UpdateReferenceOutlineOptionSchema,
  UpdateRuleOverrideSchema,
  UpdateSemanticKeywordsSchema,
  UpdateWpSiteSchema,
  WpPostStatusSchema,
  WritingBatchCreateSchema,
  WritingBatchRetrySchema,
  WritingBatchSelectionSchema,
  WritingStyleSchema,
  type ClaudeRisk,
} from '@seo/shared';
import { z } from 'zod';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A function of the tool that Claude can be allowed to use. */
export type Action = {
  /** Also the name Claude calls it by. Never rename: saved permissions use it. */
  id: string;
  title: string;
  risk: ClaudeRisk;
  /** What Claude needs to know beyond the title. */
  hint?: string;
  /** `{id}` is a number, `{id:text}` a string. */
  route?: [Method, string];
  query?: z.ZodRawShape;
  body?: z.ZodType;
  /** Sent as is; Claude cannot change it. */
  fixedBody?: unknown;
  /** Answers with pictures for Claude to look at instead of text. */
  returnsImages?: true;
  /** Input of an action without a route, which `ToolRunner` carries out itself. */
  input?: z.ZodRawShape;
};
export type ActionGroup = { id: string; title: string; actions: Action[] };

const page = {
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).default(0),
};
const search = z.string().optional().describe('Chữ cần tìm');
const days = { days: z.number().int().min(1).max(365).default(30) };
const waitsForJob =
  'Chạy nền vài phút, trả về ngay. Màn hình tự hiện tiến độ của lượt và nút để người dùng nhờ bạn đọc kết quả khi xong, nên đừng gọi lại nhiều lần để chờ và đừng bảo họ quay lại nhắn.';
const preview = z.object({ draftVersionId: z.number().int().positive() });
const imageSearch = {
  q: z.string().min(2).max(200),
  limit: z.number().int().min(1).max(20).default(12),
};
const imagePlace = z.object({ referenceUrl: z.url() });

export const ACTION_GROUPS: ActionGroup[] = [
  {
    id: 'overview',
    title: 'Tổng quan',
    actions: [
      {
        id: 'tool_overview',
        title: 'Đếm số lượt nghiên cứu, bài viết, sản phẩm đang có',
        risk: 'read',
        hint: 'Dùng cho câu hỏi "đang có bao nhiêu". Mục không được cấp quyền xem sẽ bị bỏ qua.',
        input: {},
      },
      {
        id: 'jobs_get',
        title: 'Xem tiến độ việc chạy nền',
        risk: 'read',
        route: ['GET', '/jobs/{jobId:text}'],
      },
    ],
  },
  {
    id: 'research',
    title: 'Nghiên cứu từ khóa',
    actions: [
      {
        id: 'research_list',
        title: 'Xem danh sách lượt nghiên cứu',
        risk: 'read',
        route: ['GET', '/research/runs'],
        query: {
          ...page,
          q: search,
          status: z
            .enum(['all', 'done', 'busy', 'awaiting_budget', 'failed'])
            .optional(),
        },
      },
      {
        id: 'research_get',
        title: 'Xem từ khóa và cụm của một lượt',
        risk: 'read',
        route: ['GET', '/research/runs/{id}'],
      },
      {
        id: 'research_cluster_handoff',
        title: 'Lấy dữ liệu một cụm để viết bài',
        risk: 'read',
        route: ['GET', '/research/clusters/{id}/handoff'],
      },
      {
        id: 'keyword_suggest',
        title: 'Lấy gợi ý tìm kiếm của Google và DuckDuckGo',
        risk: 'read',
        hint: 'Miễn phí. Không có lượt tìm.',
        route: ['POST', '/search/suggest'],
        body: z.object({ queries: z.array(z.string().min(1)).min(1).max(6) }),
      },
      {
        id: 'research_create',
        title: 'Chạy lượt nghiên cứu từ khóa mới',
        risk: 'paid',
        hint: `${waitsForJob} Lấy groupId từ catalog_groups. Trả về similarRunId nghĩa là đã có lượt gần giống: hỏi người dùng trước khi gửi lại với force.`,
        route: ['POST', '/research/runs'],
        body: CreateRunSchema,
      },
      {
        id: 'research_rerun',
        title: 'Lọc hoặc phân cụm lại',
        risk: 'paid',
        hint: `Ghi đè kết quả bước đó, gồm cả phần đã sửa tay. ${waitsForJob}`,
        route: ['POST', '/research/runs/{id}/rerun'],
        body: RerunSchema,
      },
      {
        id: 'research_resume',
        title: 'Chạy tiếp lượt bị lỗi hoặc bị ngắt',
        risk: 'paid',
        hint: `Giữ nguyên từ khóa và cụm đã có. ${waitsForJob}`,
        route: ['POST', '/research/runs/{id}/resume'],
      },
      {
        id: 'research_assign',
        title: 'Xếp từ khóa lẻ vào cụm',
        risk: 'paid',
        hint: waitsForJob,
        route: ['POST', '/research/runs/{id}/assign'],
      },
      {
        id: 'research_map',
        title: 'Gắn cụm với trang đích bằng AI',
        risk: 'paid',
        route: ['POST', '/research/runs/{id}/map'],
        body: MapRequestSchema,
      },
      {
        id: 'research_locations',
        title: 'Gom từ khóa theo tỉnh thành',
        risk: 'write',
        hint: waitsForJob,
        route: ['POST', '/research/runs/{id}/locations'],
      },
      {
        id: 'research_edit_keywords',
        title: 'Sửa trạng thái và cụm của từ khóa',
        risk: 'write',
        route: ['PATCH', '/research/keywords'],
        body: KeywordEditsSchema,
      },
      {
        id: 'research_add_volume',
        title: 'Thêm lượt tìm người dùng dán vào',
        risk: 'write',
        hint: 'Chỉ dùng số người dùng đưa, không tự ước lượng.',
        input: {
          id: z.number().int().positive(),
          volumes: z
            .array(
              z.object({
                keyword: z.string().min(1).max(200),
                volume: z.number().int().min(0),
              }),
            )
            .min(1)
            .max(1000),
        },
      },
      {
        id: 'research_edit_cluster',
        title: 'Sửa tên, từ khóa chính, ý định của cụm',
        risk: 'write',
        route: ['PATCH', '/research/clusters/{id}'],
        body: ClusterEditSchema,
      },
      {
        id: 'research_edit_target',
        title: 'Chọn trang đích cho cụm',
        risk: 'write',
        route: ['PATCH', '/research/clusters/{id}/target'],
        body: PatchClusterTargetSchema,
      },
    ],
  },
  {
    id: 'competitors',
    title: 'Nghiên cứu đối thủ',
    actions: [
      {
        id: 'competitors_list',
        title: 'Xem danh sách lượt phân tích',
        risk: 'read',
        route: ['GET', '/competitors/runs'],
        query: { ...page, q: search },
      },
      {
        id: 'competitors_get',
        title: 'Xem trạng thái một lượt',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}'],
      },
      {
        id: 'competitors_report',
        title: 'Đọc báo cáo đầy đủ của một lượt',
        risk: 'read',
        hint: 'Gồm trang xếp hạng, tiêu đề các mục, so sánh và nhận định. Rất dài: chỉ gọi khi cần toàn bộ.',
        route: ['GET', '/competitors/runs/{id}/report'],
      },
      {
        id: 'competitors_serp',
        title: 'Xem kết quả Google của lượt',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/serp'],
      },
      {
        id: 'competitors_pages',
        title: 'Xem các trang đối thủ đã đọc',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/pages'],
      },
      {
        id: 'competitors_selected',
        title: 'Xem các trang đã chọn để so sánh',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/competitors'],
      },
      {
        id: 'competitors_workspace',
        title: 'Xem tên miền và nhóm trang',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/workspace'],
      },
      {
        id: 'competitors_domain_keywords',
        title: 'Xem từ khóa theo tên miền',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/domain-keywords'],
      },
      {
        id: 'competitors_comparison',
        title: 'Xem bảng so sánh với Hupuna',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/comparison'],
      },
      {
        id: 'competitors_insights',
        title: 'Xem nhận định đã có',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/insights'],
      },
      {
        id: 'competitors_handoff',
        title: 'Lấy dữ liệu để lập dàn ý',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/handoff'],
      },
      {
        id: 'competitors_candidates',
        title: 'Xem từ khóa ứng viên',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/candidates'],
        query: CandidateListQuerySchema.shape,
      },
      {
        id: 'competitors_approved_keywords',
        title: 'Xem từ khóa đã duyệt',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/approved-keywords'],
      },
      {
        id: 'competitors_review_estimate',
        title: 'Ước tính lượt AI đánh giá từ khóa',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/review-estimate'],
      },
      {
        id: 'competitors_review_latest',
        title: 'Xem lượt AI đánh giá gần nhất',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/reviews/latest'],
      },
      {
        id: 'competitors_outline',
        title: 'Xem dàn ý tham khảo',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/reference-outline'],
      },
      {
        id: 'competitors_reading',
        title: 'Xem ý chính từ toàn bộ bài top và nguồn nước ngoài',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/reading'],
      },
      {
        id: 'competitors_semantic',
        title: 'Xem từ khóa ngữ nghĩa',
        risk: 'read',
        route: ['GET', '/competitors/runs/{id}/semantic-keywords'],
      },
      {
        id: 'competitors_create',
        title: 'Tạo lượt phân tích từ một cụm',
        risk: 'write',
        hint: 'Chỉ tạo lượt. Sau đó gọi competitors_search để lấy kết quả Google.',
        route: ['POST', '/competitors/runs'],
        body: CreateCompetitorRunSchema,
      },
      {
        id: 'competitors_create_direct',
        title: 'Tạo lượt phân tích từ một từ khóa',
        risk: 'write',
        hint: 'Chỉ tạo lượt. Sau đó gọi competitors_search để lấy kết quả Google.',
        route: ['POST', '/competitors/runs/direct'],
        body: CreateDirectCompetitorRunSchema,
      },
      {
        id: 'competitors_search',
        title: 'Lấy kết quả Google cho lượt',
        risk: 'paid',
        hint: `Tốn điểm tra Google. ${waitsForJob}`,
        route: ['POST', '/competitors/runs/{id}/serp'],
      },
      {
        id: 'competitors_find_domain_keywords',
        title: 'Tìm từ khóa theo tên miền',
        risk: 'paid',
        hint: waitsForJob,
        route: ['POST', '/competitors/runs/{id}/domain-keywords'],
      },
      {
        id: 'competitors_add_domain',
        title: 'Thêm một tên miền đối thủ',
        risk: 'write',
        hint: waitsForJob,
        route: ['POST', '/competitors/runs/{id}/domains'],
        body: AddCompetitorDomainSchema,
      },
      {
        id: 'competitors_select_pages',
        title: 'Chọn trang để đọc và so sánh',
        risk: 'write',
        hint: waitsForJob,
        route: ['POST', '/competitors/runs/{id}/select'],
        body: SelectCompetitorPagesSchema,
      },
      {
        id: 'competitors_compare',
        title: 'Tính lại bảng so sánh',
        risk: 'write',
        route: ['POST', '/competitors/runs/{id}/comparison'],
      },
      {
        id: 'competitors_generate_insights',
        title: 'Tạo nhận định bằng AI của tool',
        risk: 'paid',
        hint: 'Bạn tự đọc báo cáo và nhận định được; chỉ gọi khi người dùng muốn lưu nhận định vào lượt.',
        route: ['POST', '/competitors/runs/{id}/insights'],
      },
      {
        id: 'competitors_rerun',
        title: 'Chạy lại một bước phân tích',
        risk: 'paid',
        route: ['POST', '/competitors/runs/{id}/rerun'],
        body: RerunCompetitorAnalysisSchema,
      },
      {
        id: 'competitors_classify_page',
        title: 'Sửa loại của một trang',
        risk: 'write',
        route: ['PATCH', '/competitors/pages/{pageId}/classification'],
        body: PageClassificationEditSchema,
      },
      {
        id: 'competitors_extract_candidates',
        title: 'Rút từ khóa ứng viên từ các trang',
        risk: 'write',
        route: ['POST', '/competitors/runs/{id}/candidates/extract'],
      },
      {
        id: 'competitors_enrich_volume',
        title: 'Bổ sung lượt tìm miễn phí cho ứng viên',
        risk: 'write',
        route: ['POST', '/competitors/runs/{id}/candidates/enrich-volume'],
      },
      {
        id: 'competitors_add_candidates',
        title: 'Thêm từ khóa ứng viên',
        risk: 'write',
        route: ['POST', '/competitors/runs/{id}/candidates/manual'],
        body: AddManualCandidatesSchema,
      },
      {
        id: 'competitors_edit_candidate',
        title: 'Sửa một từ khóa ứng viên',
        risk: 'write',
        route: ['PATCH', '/competitors/candidates/{id}'],
        body: CandidateEditSchema,
      },
      {
        id: 'competitors_decide_candidates',
        title: 'Duyệt hoặc loại nhiều ứng viên',
        risk: 'write',
        route: ['POST', '/competitors/runs/{id}/candidates/bulk-decision'],
        body: CandidateBulkDecisionSchema,
      },
      {
        id: 'competitors_start_review',
        title: 'Cho nhiều AI đánh giá ứng viên',
        risk: 'paid',
        hint: `Xem competitors_review_estimate trước. ${waitsForJob}`,
        route: ['POST', '/competitors/runs/{id}/reviews'],
        body: StartReviewSchema,
      },
      {
        id: 'competitors_generate_outline',
        title: 'Tạo dàn ý tham khảo bằng AI của tool',
        risk: 'paid',
        hint: waitsForJob,
        route: ['POST', '/competitors/runs/{id}/reference-outline'],
      },
      {
        id: 'competitors_edit_outline',
        title: 'Sửa dàn ý tham khảo',
        risk: 'write',
        route: ['PATCH', '/competitors/runs/{id}/reference-outline'],
        body: UpdateReferenceOutlineOptionSchema,
      },
      {
        id: 'competitors_read_top',
        title: 'Đọc hết bài top và nguồn nước ngoài bằng AI của tool',
        risk: 'paid',
        hint: waitsForJob,
        route: ['POST', '/competitors/runs/{id}/reading'],
      },
      {
        id: 'competitors_generate_semantic',
        title: 'Tạo từ khóa ngữ nghĩa bằng AI của tool',
        risk: 'paid',
        route: ['POST', '/competitors/runs/{id}/semantic-keywords/generate'],
      },
      {
        id: 'competitors_edit_semantic',
        title: 'Sửa từ khóa ngữ nghĩa',
        risk: 'write',
        route: ['PATCH', '/competitors/runs/{id}/semantic-keywords'],
        body: UpdateSemanticKeywordsSchema,
      },
      {
        id: 'competitors_delete',
        title: 'Xóa một lượt phân tích',
        risk: 'danger',
        route: ['DELETE', '/competitors/runs/{id}'],
      },
    ],
  },
  {
    id: 'articles',
    title: 'Bài viết',
    actions: [
      {
        id: 'articles_list',
        title: 'Xem danh sách bài viết',
        risk: 'read',
        route: ['GET', '/writing/articles'],
        query: { ...page, q: search, status: ArticleStatusSchema.optional() },
      },
      {
        id: 'articles_get',
        title: 'Đọc một bài: dàn ý, nội dung, lỗi',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}'],
      },
      {
        id: 'articles_run_wait',
        title: 'Đợi lượt AI đang chạy của một bài',
        risk: 'read',
        hint: 'Dùng khi bài đang được AI lập dàn ý hoặc viết. Trả về khi lượt đó xong, rồi đọc lại bài.',
        route: ['GET', '/writing/articles/{id}/run'],
      },
      {
        id: 'articles_run_stop',
        title: 'Dừng lượt AI đang chạy của một bài',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/run/stop'],
      },
      {
        id: 'articles_versions',
        title: 'Xem các phiên bản của bài',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}/versions'],
      },
      {
        id: 'articles_version',
        title: 'Đọc một phiên bản cũ',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}/versions/{versionId}'],
      },
      {
        id: 'articles_products',
        title: 'Xem sản phẩm dùng cho bài',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}/products'],
      },
      {
        id: 'articles_backlinks',
        title: 'Xem backlink đã kiểm tra',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}/backlinks'],
      },
      {
        id: 'articles_models',
        title: 'Xem các AI viết bài của tool',
        risk: 'read',
        route: ['GET', '/writing/articles/models'],
      },
      {
        id: 'articles_link_ideas',
        title: 'Gợi ý trang để đặt link nội bộ',
        risk: 'read',
        route: ['POST', '/writing/articles/idea-links'],
        body: z.object({
          focusKeyword: z.string().min(1).max(500),
          secondaryKeywords: z.array(z.string()).max(50).default([]),
        }),
      },
      {
        id: 'articles_read_page',
        title: 'Đọc bài cũ từ một đường dẫn để viết lại',
        risk: 'read',
        route: ['POST', '/writing/articles/rewrite/preview'],
        body: z.object({ url: z.url() }),
      },
      {
        id: 'articles_check',
        title: 'Chấm bài bằng bộ quy tắc',
        risk: 'write',
        hint: 'Chỉ dùng luật code, không tốn tiền. Lưu kết quả chấm vào bài.',
        route: ['POST', '/writing/articles/{id}/draft/check'],
        fixedBody: { useJudge: false },
      },
      {
        id: 'articles_check_outline',
        title: 'Chấm dàn ý bằng bộ quy tắc',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/outline/check'],
        fixedBody: { useJudge: false },
      },
      {
        id: 'articles_save_written',
        title: 'Lưu bài Claude viết vào Bài viết',
        risk: 'write',
        hint: 'Cách nên dùng khi người dùng nhờ viết bài rồi lưu: bạn tự viết, không tốn tiền API. markdown phải mở đầu bằng khối --- có title, meta, slug, rồi một dòng # H1, mở bài, các mục ## và ###, "## Câu hỏi thường gặp" ở cuối. Bài lưu dạng nháp và được chấm ngay.',
        input: {
          keyword: z.string().trim().min(1).max(200),
          secondary: z.array(z.string().trim().min(1)).max(30).default([]),
          pageType: z.enum(['blog', 'product']).default('blog'),
          intent: z
            .enum([
              'informational',
              'commercial',
              'transactional',
              'navigational',
            ])
            .default('informational'),
          groupId: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('Lấy từ catalog_groups'),
          facts: z
            .string()
            .max(2000)
            .default('')
            .describe('Thông tin riêng về Hupuna mà người dùng đã đưa'),
          competitorRunId: z.number().int().positive().optional(),
          markdown: z.string().min(200).max(60_000),
        },
      },
      {
        id: 'articles_edit_text',
        title: 'Sửa câu chữ trong bài',
        risk: 'write',
        hint: 'Mỗi find phải chép đúng nguyên văn và chỉ xuất hiện một lần trong cả bài. Bài cũ vẫn còn trong các phiên bản.',
        input: {
          id: z.number().int().positive(),
          edits: z
            .array(z.object({ find: z.string().min(1), replace: z.string() }))
            .min(1)
            .max(50),
        },
      },
      {
        id: 'articles_save_draft',
        title: 'Thay toàn bộ nội dung bài',
        risk: 'write',
        hint: 'Lấy draft từ articles_get, sửa rồi gửi lại trọn vẹn. Chỉ sửa vài câu thì dùng articles_edit_text.',
        route: ['PUT', '/writing/articles/{id}/draft'],
        body: DraftDocSchema,
      },
      {
        id: 'articles_create',
        title: 'Tạo bài mới để tool lập dàn ý',
        risk: 'write',
        route: ['POST', '/writing/articles'],
        body: ArticleCreateSchema,
      },
      {
        id: 'articles_create_series',
        title: 'Viết nhiều bài khác góc từ một từ khóa bằng AI của tool',
        risk: 'paid',
        hint: 'Tạo 2 đến 4 bài, mỗi bài một góc, viết lần lượt trong nền, mỗi bài vài phút. Trả về ngay danh sách bài.',
        route: ['POST', '/writing/articles/series'],
        body: z.object({
          article: ArticleCreateSchema,
          count: z.number().int().min(2).max(4),
        }),
      },
      {
        id: 'articles_create_many',
        title: 'Viết nhiều từ khóa một lượt bằng AI của tool',
        risk: 'paid',
        hint: 'Mỗi từ khóa một bài, tối đa 10, viết lần lượt trong nền, mỗi bài vài phút. Trả về ngay danh sách bài.',
        route: ['POST', '/writing/articles/many'],
        body: z.object({
          articles: z.array(ArticleCreateSchema).min(1).max(10),
        }),
      },
      {
        id: 'articles_write',
        title: 'Viết trọn một bài đã tạo bằng AI của tool',
        risk: 'paid',
        hint: 'Lập dàn ý nếu bài chưa có, tự duyệt rồi viết cả bài, mất vài phút. Chỉ dùng cho bài chưa có nội dung.',
        route: ['POST', '/writing/articles/{id}/write'],
      },
      {
        id: 'articles_save_outline',
        title: 'Sửa dàn ý',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/outline'],
        body: OutlineDocSchema,
      },
      {
        id: 'articles_approve_outline',
        title: 'Duyệt dàn ý',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/outline/approve'],
      },
      {
        id: 'articles_suggest_links',
        title: 'Tìm chỗ đặt link trong bài',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/draft/links/suggest'],
      },
      {
        id: 'articles_save_links',
        title: 'Lưu danh sách link của bài',
        risk: 'write',
        hint: 'Thay cả danh sách cũ. anchor phải có nguyên văn trong mục đó.',
        route: ['PUT', '/writing/articles/{id}/draft/links'],
        body: z.object({ links: z.array(DraftLinkSchema) }),
      },
      {
        id: 'articles_facts',
        title: 'Sửa thông tin Hupuna của bài',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/facts'],
        body: ArticleFactsSchema,
      },
      {
        id: 'articles_keyword',
        title: 'Đổi từ khóa chính, kể cả trong dàn ý và bài đã viết',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/keyword'],
        body: ArticleKeywordSchema,
      },
      {
        id: 'articles_style',
        title: 'Đổi giọng văn và độ dài',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/style'],
        body: WritingStyleSchema,
      },
      {
        id: 'articles_type',
        title: 'Đổi loại bài',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/type'],
        body: ArticleTypeBodySchema,
      },
      {
        id: 'articles_set_products',
        title: 'Chọn sản phẩm cho bài',
        risk: 'write',
        route: ['PUT', '/writing/articles/{id}/products'],
        body: ArticleProductsSchema,
      },
      {
        id: 'articles_duplicate',
        title: 'Nhân bản bài',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/duplicate'],
      },
      {
        id: 'articles_restore',
        title: 'Quay lại một phiên bản cũ',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/versions/{versionId}/restore'],
      },
      {
        id: 'articles_skip_finding',
        title: 'Cho qua một lỗi, kèm lý do',
        risk: 'write',
        hint: 'Chỉ dùng khi người dùng đồng ý bỏ qua lỗi đó.',
        route: ['POST', '/writing/articles/{id}/skips'],
        body: SkipRequestSchema,
      },
      {
        id: 'articles_unskip_finding',
        title: 'Bỏ việc cho qua một lỗi',
        risk: 'write',
        route: ['DELETE', '/writing/articles/{id}/skips'],
        query: { ruleId: z.string(), quote: z.string().optional() },
      },
      {
        id: 'articles_check_backlink',
        title: 'Kiểm tra backlink trên một trang',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/backlinks'],
        body: z.object({ sourceUrl: z.url(), publishedUrl: z.url() }),
      },
      {
        id: 'articles_research',
        title: 'Tra cứu thêm nguồn cho bài',
        risk: 'paid',
        route: ['POST', '/writing/articles/{id}/research'],
      },
      {
        id: 'articles_generate_outline',
        title: 'Lập dàn ý bằng AI của tool',
        risk: 'paid',
        hint: 'Mất vài phút.',
        route: ['POST', '/writing/articles/{id}/outline/generate'],
      },
      {
        id: 'articles_generate',
        title: 'Viết bài bằng AI của tool',
        risk: 'paid',
        hint: 'Mất vài phút, cần dàn ý đã duyệt. Bài đang viết dở thì gửi resume: true để chỉ viết phần còn thiếu, giữ phần đã có. Chỉ dùng khi người dùng muốn AI của tool viết; còn không thì bạn tự viết và gọi articles_save_written.',
        route: ['POST', '/writing/articles/{id}/draft/generate'],
        body: z.object({ resume: z.boolean().default(false) }),
      },
      {
        id: 'articles_regenerate_section',
        title: 'Viết lại một mục bằng AI của tool',
        risk: 'paid',
        hint: 'index đếm từ 0.',
        route: [
          'POST',
          '/writing/articles/{id}/draft/sections/{index}/regenerate',
        ],
      },
      {
        id: 'articles_ideas',
        title: 'Xin thêm title, meta, mở bài từ AI của tool',
        risk: 'paid',
        route: ['POST', '/writing/articles/{id}/ideas'],
        body: z.object({ field: z.enum(['title', 'meta', 'sapo']) }),
      },
      {
        id: 'articles_closing',
        title: 'Xem bài liên quan và nguồn tham khảo ở cuối bài',
        risk: 'read',
        route: ['GET', '/writing/articles/{id}/closing'],
      },
      {
        id: 'articles_export',
        title: 'Lấy HTML để dán vào WordPress',
        risk: 'read',
        hint: 'Bài phải được duyệt trước.',
        route: ['GET', '/writing/articles/{id}/export'],
      },
      {
        id: 'articles_approve',
        title: 'Duyệt bài',
        risk: 'danger',
        hint: 'Quy trình yêu cầu có người đọc trước khi duyệt.',
        route: ['POST', '/writing/articles/{id}/approve'],
        body: z.object({
          draftVersionId: z.number().int().positive(),
          expectedRevision: z.number().int().min(0).optional(),
        }),
      },
      {
        id: 'articles_delete',
        title: 'Xóa bài',
        risk: 'danger',
        route: ['DELETE', '/writing/articles/{id}'],
      },
    ],
  },
  {
    id: 'images',
    title: 'Hình ảnh',
    actions: [
      {
        id: 'images_find_site',
        title: 'Tìm ảnh thật trên website Hupuna',
        risk: 'read',
        hint: 'Tìm ở đây trước, gồm ảnh sản phẩm và ảnh trong bài viết. q ngắn, có dấu; không ra thì đổi từ, ví dụ "hộp nam châm" rồi "hộp trà". Trả về url để dùng với article_images_use_real và previewUrl để xem bằng images_look.',
        route: ['GET', '/image-sources/site'],
        query: imageSearch,
      },
      {
        id: 'images_find_free',
        title: 'Tìm ảnh ngoài có giấy phép dùng lại',
        risk: 'read',
        hint: 'Chỉ khi website Hupuna không có ảnh hợp. Từ khóa tiếng Anh. Tìm cùng lúc nhiều kho (Pexels, Pixabay, Wikimedia Commons, Openverse). Chỉ gồm ảnh được dùng cho mục đích thương mại; tool tự ghi nguồn dưới ảnh. Đây không phải sản phẩm của Hupuna: chỉ dùng minh họa điều chung, alt và chú thích không được nói là hàng Hupuna.',
        route: ['GET', '/image-sources/free'],
        query: imageSearch,
      },
      {
        id: 'images_find_web',
        title: 'Tìm ảnh trên toàn mạng (Google)',
        risk: 'paid',
        hint: 'Mỗi lần tìm tốn một điểm Serper. scope "site": ảnh của hupuna.com mà Google biết, dùng được với article_images_use_real; gọi khi images_find_site lỗi. scope "web": ảnh của mọi trang, chưa rõ quyền dùng nên chỉ để tham khảo; đưa người dùng pageUrl và nói rõ điều này, không gắn vào bài.',
        route: ['GET', '/image-sources/web'],
        query: {
          q: imageSearch.q,
          scope: z.enum(['web', 'site']).optional(),
        },
      },
      {
        id: 'images_look',
        title: 'Nhìn ảnh trước khi chọn',
        risk: 'read',
        hint: 'Đưa tối đa 4 previewUrl mỗi lần. Chỉ chọn ảnh khớp cảnh của vị trí đó; alt phải tả đúng thứ thấy trong ảnh.',
        returnsImages: true,
        route: ['POST', '/image-sources/look'],
        body: z.object({ urls: z.array(z.url()).min(1).max(4) }),
      },
      {
        id: 'images_list',
        title: 'Xem thư viện ảnh',
        risk: 'read',
        route: ['GET', '/images'],
        query: { ...page, q: search },
      },
      {
        id: 'images_status',
        title: 'Xem dịch vụ tạo ảnh có chạy không',
        risk: 'read',
        route: ['GET', '/images/muse-status'],
      },
      {
        id: 'images_job',
        title: 'Xem tiến độ một ảnh trong thư viện',
        risk: 'read',
        route: ['GET', '/images/jobs/{jobId:text}'],
      },
      {
        id: 'article_images_save',
        title: 'Lưu danh sách ảnh của bài',
        risk: 'write',
        hint: 'Thay cả danh sách, tối đa 6 ảnh. Bạn tự nghĩ cảnh chụp và alt được, không cần AI của tool. sectionIndex -1 là ảnh sau mở bài (một ảnh), từ 0 là số thứ tự mục trong bài. Lưu danh sách trước, sau đó gắn ảnh cho từng vị trí.',
        route: ['PUT', '/writing/articles/{id}/images'],
        body: z.object({ images: z.array(ImageIdeaSchema).max(20) }),
      },
      {
        id: 'article_images_edit',
        title: 'Sửa alt, chú thích, vị trí ảnh',
        risk: 'write',
        route: ['PATCH', '/writing/articles/{id}/images/{index}'],
        body: z.object({
          shot: z.string().min(1).max(1000).optional(),
          alt: z.string().optional(),
          caption: z.string().nullable().optional(),
          sectionIndex: z.number().int().nullable().optional(),
          placement: z.enum(['top', 'bottom']).nullable().optional(),
        }),
      },
      {
        id: 'article_images_select',
        title: 'Chọn hoặc bỏ ảnh trong bài',
        risk: 'write',
        route: ['PATCH', '/writing/articles/{id}/images/{index}/selection'],
        body: z.object({ selected: z.boolean() }),
      },
      {
        id: 'article_images_use_real',
        title: 'Gắn ảnh thật của Hupuna vào bài',
        risk: 'write',
        hint: 'index là thứ tự trong danh sách ảnh của bài, từ 0. referenceUrl là url từ images_find_site. Ảnh khác cảnh đã ghi thì sửa alt cho đúng ảnh bằng article_images_edit.',
        route: ['POST', '/writing/articles/{id}/images/{index}/use-real'],
        body: imagePlace,
      },
      {
        id: 'article_images_use_free',
        title: 'Gắn ảnh có giấy phép vào bài, kèm nguồn',
        risk: 'write',
        hint: 'freeImageId là id từ images_find_free. Sau đó sửa alt cho đúng ảnh bằng article_images_edit.',
        route: ['POST', '/writing/articles/{id}/images/{index}/use-free'],
        body: z.object({ freeImageId: z.string().min(3).max(80) }),
      },
      {
        id: 'article_images_use_version',
        title: 'Đổi về một bản ảnh trước',
        risk: 'write',
        hint: 'imageId là generatedImageId trong versions của ảnh.',
        route: ['POST', '/writing/articles/{id}/images/{index}/use-version'],
        body: z.object({ imageId: z.string().length(32) }),
      },
      {
        id: 'images_suggest',
        title: 'Xin ý tưởng ảnh từ AI của tool',
        risk: 'paid',
        route: ['POST', '/images/suggestions'],
        body: z.object({ topic: z.string().min(3).max(2000) }),
      },
      {
        id: 'images_create',
        title: 'Tạo ảnh mới vào thư viện',
        risk: 'paid',
        hint: 'Chạy nền, xem bằng images_job.',
        route: ['POST', '/images/jobs'],
        body: z.object({
          prompt: z.string().min(1).max(2000),
          count: z.number().int().min(1).max(4).default(1),
        }),
      },
      {
        id: 'images_edit',
        title: 'Sửa một ảnh trong thư viện bằng AI',
        risk: 'paid',
        route: ['POST', '/images/{imageId:text}/edit'],
        body: z.object({ prompt: z.string().min(1).max(2000) }),
      },
      {
        id: 'article_images_suggest',
        title: 'Lập danh sách ảnh cho bài bằng AI của tool',
        risk: 'paid',
        route: ['POST', '/writing/articles/{id}/images'],
      },
      {
        id: 'article_images_preview',
        title: 'Tạo ảnh xem trước cho cả bài',
        risk: 'paid',
        route: ['POST', '/writing/articles/{id}/images/auto-preview'],
        body: preview,
      },
      {
        id: 'article_images_text',
        title: 'Vẽ ảnh theo cảnh đã ghi, hoặc sửa ảnh đang có',
        risk: 'paid',
        hint: 'Có change (lời yêu cầu sửa) thì chỉ sửa điểm đó trên ảnh đang có, không có thì vẽ mới. Ảnh chờ người dùng duyệt.',
        route: ['POST', '/writing/articles/{id}/images/{index}/generate-text'],
        body: preview.extend({ change: z.string().min(1).max(1000).optional() }),
      },
      {
        id: 'article_images_generate',
        title: 'Tạo ảnh cho một vị trí trong bài',
        risk: 'paid',
        hint: 'Ảnh tạo xong chờ người dùng duyệt ở bước Duyệt và xuất rồi mới vào bài.',
        route: ['POST', '/writing/articles/{id}/images/{index}/generate'],
        body: imagePlace,
      },
      {
        id: 'article_images_published',
        title: 'Ghi địa chỉ trên website cho ảnh đã tải lên WordPress',
        risk: 'write',
        hint: 'Chỉ ghi vào tool, không tải gì lên website. imageId là generatedImageId của ảnh, url là địa chỉ của đúng ảnh đó trên hupuna.com.',
        route: ['POST', '/writing/articles/{id}/images/published'],
        body: z.object({
          imageId: z.string(),
          url: z.url(),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
        }),
      },
      {
        id: 'article_images_publish',
        title: 'Đẩy ảnh của bài lên WordPress',
        risk: 'danger',
        hint: 'Ảnh lên website thật.',
        route: ['POST', '/writing/articles/{id}/images/publish-wp'],
      },
    ],
  },
  {
    id: 'batches',
    title: 'Viết theo lô và nhóm bài',
    actions: [
      {
        id: 'batches_list',
        title: 'Xem các lô',
        risk: 'read',
        route: ['GET', '/writing-batches'],
        query: { ...page, q: search },
      },
      {
        id: 'batches_get',
        title: 'Xem một lô',
        risk: 'read',
        route: ['GET', '/writing-batches/{id:text}'],
      },
      {
        id: 'batches_capabilities',
        title: 'Xem chế độ viết lô đang bật',
        risk: 'read',
        route: ['GET', '/writing-batches/capabilities'],
      },
      {
        id: 'batches_preview',
        title: 'Ước tính chi phí một lô',
        risk: 'read',
        route: ['POST', '/writing-batches/preview'],
        body: WritingBatchSelectionSchema,
      },
      {
        id: 'article_groups_list',
        title: 'Xem các nhóm bài',
        risk: 'read',
        route: ['GET', '/writing/groups'],
      },
      {
        id: 'article_groups_get',
        title: 'Xem một nhóm bài',
        risk: 'read',
        route: ['GET', '/writing/groups/{groupId:text}'],
      },
      {
        id: 'batches_freeze_outline',
        title: 'Chốt dàn ý để viết lô',
        risk: 'write',
        route: ['POST', '/writing/articles/{id}/outline/snapshot'],
        body: z.object({ outlineVersionId: z.number().int().positive() }),
      },
      {
        id: 'article_groups_create',
        title: 'Tạo nhóm bài',
        risk: 'write',
        route: ['POST', '/writing/groups'],
        body: z.object({
          batchId: z.string().min(1),
          snapshotId: z.string().min(1),
        }),
      },
      {
        id: 'article_groups_add_variant',
        title: 'Thêm bản viết khác giọng',
        risk: 'write',
        route: ['POST', '/writing/groups/{groupId:text}/variants'],
        body: z.object({ style: WritingStyleSchema }),
      },
      {
        id: 'article_groups_select',
        title: 'Chọn bản dùng trong nhóm',
        risk: 'write',
        route: ['POST', '/writing/groups/{groupId:text}/select'],
        body: z.object({
          articleId: z.number().int().positive(),
          expectedVersionId: z.number().int().positive(),
          expectedRevision: z.number().int().min(0),
          confirmUnapprove: z.boolean().default(false),
        }),
      },
      {
        id: 'batches_cancel',
        title: 'Dừng một lô',
        risk: 'write',
        route: ['POST', '/writing-batches/{id:text}/cancel'],
      },
      {
        id: 'batches_create',
        title: 'Chạy một lô',
        risk: 'paid',
        hint: 'Gọi batches_preview trước và nói chi phí cho người dùng.',
        route: ['POST', '/writing-batches'],
        body: WritingBatchCreateSchema,
      },
      {
        id: 'batches_retry',
        title: 'Viết lại các bài lỗi trong lô',
        risk: 'paid',
        route: ['POST', '/writing-batches/{id:text}/retry'],
        body: WritingBatchRetrySchema,
      },
    ],
  },
  {
    id: 'pipelines',
    title: 'Quy trình SEO (A → Z)',
    actions: [
      {
        id: 'pipelines_list',
        title: 'Xem các quy trình',
        risk: 'read',
        route: ['GET', '/pipelines'],
        query: { ...page, q: search },
      },
      {
        id: 'pipelines_get',
        title: 'Xem một quy trình',
        risk: 'read',
        route: ['GET', '/pipelines/{id:text}'],
      },
      {
        id: 'pipelines_create',
        title: 'Tạo quy trình',
        risk: 'write',
        route: ['POST', '/pipelines'],
        body: CreatePipelineSchema,
      },
      {
        id: 'pipelines_add_item',
        title: 'Thêm cụm vào quy trình',
        risk: 'write',
        route: ['POST', '/pipelines/{id:text}/items'],
        body: AddPipelineItemSchema,
      },
      {
        id: 'pipelines_update_item',
        title: 'Cập nhật bước của một cụm',
        risk: 'write',
        route: ['PATCH', '/pipelines/{id:text}/items/{clusterId}'],
        body: UpdatePipelineItemSchema,
      },
      {
        id: 'pipelines_remove_item',
        title: 'Bỏ cụm khỏi quy trình',
        risk: 'danger',
        route: ['DELETE', '/pipelines/{id:text}/items/{clusterId}'],
      },
      {
        id: 'pipelines_delete',
        title: 'Xóa quy trình',
        risk: 'danger',
        route: ['DELETE', '/pipelines/{id:text}'],
      },
    ],
  },
  {
    id: 'catalog',
    title: 'Website và dữ liệu',
    actions: [
      {
        id: 'catalog_summary',
        title: 'Xem tình trạng đồng bộ website',
        risk: 'read',
        route: ['GET', '/catalog/summary'],
      },
      {
        id: 'catalog_groups',
        title: 'Xem nhóm sản phẩm',
        risk: 'read',
        route: ['GET', '/catalog/groups'],
      },
      {
        id: 'catalog_products',
        title: 'Xem sản phẩm, thông số, giá',
        risk: 'read',
        hint: 'Truyền groupId để danh sách ngắn lại.',
        route: ['GET', '/catalog/products'],
        query: { groupId: z.number().int().positive().optional() },
      },
      {
        id: 'catalog_posts',
        title: 'Tìm bài đã đăng trên website',
        risk: 'read',
        route: ['GET', '/catalog/posts'],
        query: { q: search },
      },
      {
        id: 'catalog_outlines',
        title: 'Xem dàn ý các bài đã đăng',
        risk: 'read',
        route: ['GET', '/catalog/outlines'],
        query: { q: search },
      },
      {
        id: 'catalog_link_targets',
        title: 'Tìm trang để đặt link nội bộ',
        risk: 'read',
        route: ['GET', '/catalog/link-targets'],
        query: { q: z.string().describe('Từ khóa của bài') },
      },
      {
        id: 'company_get',
        title: 'Xem thông tin công ty',
        risk: 'read',
        route: ['GET', '/settings/company'],
      },
      {
        id: 'catalog_sync',
        title: 'Đồng bộ lại từ website',
        risk: 'write',
        hint: waitsForJob,
        route: ['POST', '/catalog/sync'],
      },
      {
        id: 'company_save',
        title: 'Sửa thông tin công ty',
        risk: 'danger',
        hint: 'Mọi bài viết sau này dùng thông tin này. Đọc company_get trước và gửi lại đủ các mục.',
        route: ['PUT', '/settings/company'],
        body: CompanyInfoSchema,
      },
    ],
  },
  {
    id: 'knowledge',
    title: 'Tài liệu kiến thức cho AI viết bài',
    actions: [
      {
        id: 'knowledge_list',
        title: 'Đọc tài liệu kiến thức',
        risk: 'read',
        route: ['GET', '/writing/knowledge'],
      },
      {
        id: 'knowledge_topic',
        title: 'Xem từ khóa đang nói về vật gì và sản phẩm nào đúng vật đó',
        risk: 'read',
        route: ['POST', '/writing/knowledge/topic'],
        body: z.object({
          keyword: z.string().min(1).max(200),
          secondary: z.array(z.string()).max(50).default([]),
        }),
      },
      {
        id: 'product_notes_list',
        title: 'Xem điều đã xác nhận về từng sản phẩm',
        risk: 'read',
        route: ['GET', '/writing/knowledge/products'],
      },
      {
        id: 'product_understanding',
        title: 'Xem AI hiểu sản phẩm trong từ khóa ra sao và cần hỏi gì',
        risk: 'paid',
        hint: 'needsReview là true thì hỏi người dùng các câu trong questions trước khi viết bài, không tự trả lời.',
        route: ['POST', '/writing/knowledge/understanding'],
        body: z.object({
          keyword: z.string().min(1).max(200),
          secondary: z.array(z.string()).max(50).default([]),
        }),
      },
      {
        id: 'product_note_save',
        title: 'Lưu điều người dùng xác nhận về một sản phẩm',
        risk: 'write',
        hint: 'Chỉ lưu đúng điều người dùng vừa nói, không tự suy ra.',
        route: ['POST', '/writing/knowledge/products'],
        body: z.object({
          name: z.string().min(1).max(120),
          meaning: z.string().min(1).max(2000),
          sells: z.enum(['yes', 'no', 'unknown']).default('unknown'),
          details: z.string().max(4000).default(''),
        }),
      },
      {
        id: 'product_note_delete',
        title: 'Xóa điều đã xác nhận về một sản phẩm',
        risk: 'danger',
        route: ['DELETE', '/writing/knowledge/products/{id:text}'],
      },
      {
        id: 'templates_list',
        title: 'Xem khung của từng kiểu bài và phiếu của từng loại hàng',
        risk: 'read',
        route: ['GET', '/writing/templates'],
      },
      {
        id: 'sheets_match',
        title: 'Xem từ khóa dùng phiếu sản phẩm nào',
        risk: 'read',
        route: ['GET', '/writing/templates/sheets/match'],
        query: { keyword: z.string().max(200) },
      },
      {
        id: 'frame_save',
        title: 'Thêm hoặc sửa khung bài',
        risk: 'write',
        hint: 'Có id là sửa, không có id là thêm. Mỗi dòng đánh số trong body là một phần bài phải có.',
        route: ['POST', '/writing/templates/frames'],
        body: z.object({
          id: z.string().max(60).optional(),
          name: z.string().min(1).max(80),
          pageType: z.enum(['blog', 'product']).default('blog'),
          example: z.string().max(120).default(''),
          body: z.string().min(20).max(6000),
        }),
      },
      {
        id: 'sheet_save',
        title: 'Thêm hoặc sửa phiếu sản phẩm',
        risk: 'write',
        hint: 'Có id là sửa, không có id là thêm. specs là tên thông số phải nêu, không phải giá trị của một sản phẩm.',
        route: ['POST', '/writing/templates/sheets'],
        body: z.object({
          id: z.string().max(60).optional(),
          name: z.string().min(1).max(80),
          aliases: z.array(z.string().min(1).max(300)).max(20).default([]),
          specs: z.array(z.string().min(1).max(300)).max(15).default([]),
          questions: z.array(z.string().min(1).max(300)).max(15).default([]),
          mistakes: z.array(z.string().min(1).max(300)).max(15).default([]),
        }),
      },
      {
        id: 'template_delete',
        title: 'Xóa khung hoặc phiếu tự thêm, đưa mục có sẵn về bản gốc',
        risk: 'danger',
        hint: 'kind là frames hoặc sheets.',
        route: ['DELETE', '/writing/templates/{kind:text}/{id:text}'],
      },
      {
        id: 'knowledge_save',
        title: 'Thêm hoặc sửa tài liệu',
        risk: 'write',
        hint: 'Chỉ ghi dữ kiện người dùng đưa hoặc có trên website, không tự thêm số.',
        route: ['PUT', '/writing/knowledge/{slug:text}'],
        body: z.object({
          keywords: z.array(z.string().min(1)).min(1),
          body: z.string().min(1),
        }),
      },
      {
        id: 'knowledge_delete',
        title: 'Xóa tài liệu',
        risk: 'danger',
        route: ['DELETE', '/writing/knowledge/{slug:text}'],
      },
    ],
  },
  {
    id: 'rules',
    title: 'Quy tắc chấm bài',
    actions: [
      {
        id: 'rules_list',
        title: 'Xem các quy tắc',
        risk: 'read',
        route: ['GET', '/rules/manage/rules'],
        query: { q: search, ...days },
      },
      {
        id: 'rules_phrases',
        title: 'Xem các nhóm từ cấm',
        risk: 'read',
        route: ['GET', '/rules/manage/phrases'],
      },
      {
        id: 'rules_health',
        title: 'Xem quy tắc nào hay bị vi phạm',
        risk: 'read',
        route: ['GET', '/rules/manage/health'],
        query: days,
      },
      {
        id: 'rules_audit',
        title: 'Xem lịch sử sửa quy tắc',
        risk: 'read',
        route: ['GET', '/rules/manage/audit-logs'],
        query: page,
      },
      {
        id: 'rules_writing_config',
        title: 'Xem quy tắc đang áp dụng khi viết',
        risk: 'read',
        route: ['GET', '/rules/writing-config'],
        query: { phase: z.enum(['article', 'outline']) },
      },
      {
        id: 'rules_update',
        title: 'Bật, tắt, đổi mức một quy tắc',
        risk: 'write',
        route: ['PATCH', '/rules/manage/rules/{key:text}'],
        body: UpdateRuleOverrideSchema,
      },
      {
        id: 'rules_update_phrases',
        title: 'Sửa một nhóm từ cấm',
        risk: 'write',
        hint: 'Cách dạy tool tránh một cụm từ xấu mới gặp. Gửi lại cả danh sách cũ kèm từ mới.',
        route: ['PATCH', '/rules/manage/phrases/{groupKey:text}'],
        body: UpdatePhraseGroupSchema,
      },
      {
        id: 'rules_reset',
        title: 'Đưa một quy tắc về mặc định',
        risk: 'write',
        route: ['POST', '/rules/manage/rules/{key:text}/reset'],
        body: ResetRuleOverrideSchema,
      },
      {
        id: 'rules_reset_phrases',
        title: 'Đưa một nhóm từ cấm về mặc định',
        risk: 'write',
        route: ['POST', '/rules/manage/phrases/{groupKey:text}/reset'],
        body: ResetRuleOverrideSchema,
      },
      {
        id: 'rules_rollback',
        title: 'Hoàn tác một lần sửa quy tắc',
        risk: 'write',
        route: ['POST', '/rules/manage/audit-logs/{id}/rollback'],
        body: RollbackRuleAuditSchema,
      },
      {
        id: 'rules_stress_test',
        title: 'Thử quy tắc với nhiều đoạn văn mẫu',
        risk: 'paid',
        route: ['POST', '/rules/manage/playground/stress-test'],
        body: RuleStressTestRequestSchema,
      },
    ],
  },
  {
    id: 'wordpress',
    title: 'Quản lý WordPress',
    actions: [
      {
        id: 'wordpress_sites_list',
        title: 'Xem danh sách website WordPress (chính & vệ tinh)',
        risk: 'read',
        route: ['GET', '/wordpress/sites'],
      },
      {
        id: 'wordpress_publishes_list',
        title: 'Xem lịch sử bài viết đã đẩy lên WordPress',
        risk: 'read',
        route: ['GET', '/wordpress/publishes'],
        query: {
          ...page,
          siteId: z.string().optional(),
          status: WpPostStatusSchema.optional(),
          q: search,
          articleId: z.number().int().positive().optional(),
        },
      },
      {
        id: 'wordpress_publishes_check',
        title: 'Kiểm tra bài hoặc từ khóa đã đẩy lên site nào chưa',
        risk: 'read',
        route: ['GET', '/wordpress/publishes/check'],
        query: {
          articleId: z.number().int().positive(),
          keyword: z.string().optional(),
        },
      },
      {
        id: 'wordpress_sites_create',
        title: 'Thêm một website WordPress vào danh sách quản lý',
        risk: 'write',
        route: ['POST', '/wordpress/sites'],
        body: CreateWpSiteSchema,
      },
      {
        id: 'wordpress_sites_update',
        title: 'Sửa thông tin website WordPress',
        risk: 'write',
        route: ['PATCH', '/wordpress/sites/{id:text}'],
        body: UpdateWpSiteSchema,
      },
      {
        id: 'wordpress_sites_delete',
        title: 'Xóa một website WordPress khỏi danh sách quản lý',
        risk: 'danger',
        route: ['DELETE', '/wordpress/sites/{id:text}'],
      },
      {
        id: 'wordpress_publishes_delete',
        title: 'Xóa một bản ghi lịch sử đẩy bài WordPress',
        risk: 'danger',
        route: ['DELETE', '/wordpress/publishes/{id:text}'],
      },
    ],
  },
  {
    id: 'skills',
    title: 'Skill của Claude',
    actions: [
      {
        id: 'skills_save',
        title: 'Tạo và sửa skill của chính mình',
        risk: 'write',
        hint: 'Dùng khi người dùng muốn bạn nhớ một cách làm. Đọc skill cũ bằng skill_read trước khi sửa; path là SKILL.md hoặc references/ten.md. Chỉ file được gửi mới thay đổi. Có hiệu lực từ câu hỏi sau.',
        input: {
          name: z.string().max(64),
          files: z
            .array(z.object({ path: z.string(), content: z.string() }))
            .min(1)
            .max(10),
        },
      },
    ],
  },
];

export const ACTIONS: Action[] = ACTION_GROUPS.flatMap((g) => g.actions);

/**
 * Routes Claude never gets, with the reason. A test compares this list and the actions above
 * with every route of the API and the Writer, so a new route cannot be forgotten.
 */
export const NOT_OFFERED: Record<string, string> = {
  'POST /images/requests/{}/cancel':
    'Hủy ảnh trang web đang tạo; ảnh Claude nhờ tạo không có mã tác vụ',
  'POST /images/worker/claim': 'Máy chạy Muse gọi, có khóa riêng',
  'POST /images/worker/{}/result': 'Máy chạy Muse gọi, có khóa riêng',
  'GET /health': 'Kiểm tra máy chủ, không phải chức năng',
  'POST /jobs/demo': 'Việc chạy thử của lập trình viên',
  'ALL /ai-settings':
    'Chứa khóa API và có mật khẩu quản trị riêng; khóa không được đi qua cuộc trò chuyện',
  'GET /ai-models':
    'Danh sách model cho ô chọn trên web, Claude không chạy bằng model khác',
  'GET /ai-models/internal': 'Chứa khóa API, chỉ Writer được đọc',
  'ALL /claude-cli': 'Chính trang này: Claude không tự cấp quyền cho mình',
  'ALL /article-image-jobs':
    'Hàng đợi của trang web cho cùng việc với article_images_generate',
  'POST /research/runs/{}/volume':
    'Nhận file CSV; Claude dùng research_add_volume với số người dùng dán',
  'PATCH /research/keywords/{}': 'Trùng với research_edit_keywords',
  'GET /image-sources/free/item': 'Writer gọi nội bộ khi gắn ảnh',
  'POST /writing/articles/{}/images/find':
    'Nhờ AI khác tìm, Claude tự tìm bằng images_find_site và images_find_free',
  'GET /image-sources/site/status': 'Chỉ cho giao diện',
  'POST /image-sources/site/index':
    'Trình duyệt của người dùng gửi danh sách ảnh website',
  'GET /image-sources/site/listed': 'Writer gọi nội bộ khi gắn ảnh',
  'POST /rules/check': 'Writer gọi nội bộ; Claude dùng articles_check',
  'POST /rules/check-outline':
    'Writer gọi nội bộ; Claude dùng articles_check_outline',
  'POST /rules/manage/playground/chat':
    'Trò chuyện với AI khác, Claude tự làm được',
  'POST /competitors/runs/{}/reference-outline/ai-edit':
    'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/import':
    'Claude dùng articles_save_written, có kiểm tra link',
  'POST /writing/templates/sheets/generate':
    'Nhờ AI khác soạn nháp, Claude tự làm được',
  'POST /writing/articles/{}/outline/ai-edit':
    'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/{}/outline/chat':
    'Trò chuyện với AI khác, Claude tự làm được',
  'POST /writing/articles/presence':
    'Trang web báo ai đang mở bài, không phải chức năng',
  'POST /writing/articles/{}/outline/fix':
    'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/{}/draft/ai-edit':
    'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/{}/draft/chat':
    'Trò chuyện với AI khác, Claude tự làm được',
  'POST /writing/articles/{}/draft/fix': 'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/{}/draft/review':
    'Nhờ AI khác rà bài, Claude tự làm được',
  'POST /writing/articles/{}/draft/drop-missing':
    'Nhờ AI khác sửa, Claude tự làm được',
  'POST /writing/articles/{}/images/{}/upload-real':
    'Nhận file ảnh người dùng chọn trên máy',
  'GET /writing/articles/{}/images/generated/{}':
    'File ảnh, Claude ở đây chỉ đọc chữ',
  'GET /images/generated/{}': 'File ảnh, Claude ở đây chỉ đọc chữ',
  'POST /writing/assistant/ask': 'Trò chuyện với AI khác, Claude tự làm được',
  'GET /writing/health': 'Kiểm tra máy chủ, không phải chức năng',
  'POST /wordpress/publishes':
    'Trình duyệt của người dùng ghi nhận sau khi đẩy bài trực tiếp bằng Mật khẩu ứng dụng',
  'POST /wordpress/publishes/sync':
    'Trình duyệt của người dùng gửi kết quả kiểm tra trạng thái trực tiếp từ WordPress',
};
