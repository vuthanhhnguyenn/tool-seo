import { z } from "zod";

/** openai: `<baseUrl>/chat/completions`; anthropic: `<baseUrl>/v1/messages`. */
export const AiProviderKindSchema = z.enum(["openai", "anthropic"]);
export type AiProviderKind = z.infer<typeof AiProviderKindSchema>;

export const AiProviderIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "Mã nhà cung cấp chỉ gồm chữ thường, số và dấu gạch ngang");

/**
 * Every tool step whose model can be chosen.
 * parallel: every chosen model answers and the results are compared; fallback: the next model is
 * used only when the one before fails; single: one model.
 * tasks: the names the code passes to the AI layer; writer steps use the id itself.
 */
export type AiFeature = {
  id: string;
  group: string;
  label: string;
  description: string;
  mode: "fallback" | "parallel" | "single";
  tasks: string[];
};

export const AI_DEFAULT_FEATURE = "default";

export const AI_FEATURES: AiFeature[] = [
  { id: AI_DEFAULT_FEATURE, group: "Mặc định", label: "Model mặc định", description: "Dùng cho mọi chức năng nghiên cứu và kiểm tra chưa chọn model riêng.", mode: "fallback", tasks: [] },
  { id: "kw-expand", group: "Nghiên cứu từ khóa", label: "Mở rộng từ khóa", description: "Sinh thêm biến thể từ khóa, gồm cả từ khóa theo khu vực.", mode: "fallback", tasks: ["kw-expand", "kw-location"] },
  { id: "kw-filter", group: "Nghiên cứu từ khóa", label: "Lọc từ khóa", description: "Loại từ khóa không liên quan tới sản phẩm.", mode: "fallback", tasks: ["kw-filter"] },
  { id: "cl-group", group: "Nghiên cứu từ khóa", label: "Phân cụm từ khóa", description: "Gom từ khóa thành cụm và gán ý định tìm kiếm.", mode: "fallback", tasks: ["cl-group", "cl-refine", "cl-assign"] },
  { id: "km-map", group: "Nghiên cứu từ khóa", label: "Keyword map", description: "Ghép cụm từ khóa với trang trên website.", mode: "fallback", tasks: ["km-map"] },
  { id: "competitor-review", group: "Nghiên cứu đối thủ", label: "Đánh giá bằng nhiều AI", description: "Mọi model đã chọn cùng chấm từ khóa, rồi tool so kết quả. Nên chọn từ 2 model trở lên.", mode: "parallel", tasks: ["competitor_candidate_review"] },
  { id: "competitor-outline", group: "Nghiên cứu đối thủ", label: "Dàn ý tham khảo", description: "Tổng hợp dàn ý từ các trang đối thủ và sửa dàn ý bằng AI.", mode: "fallback", tasks: ["competitor_reference_outline", "competitor_reference_outline_edit"] },
  { id: "competitor-insights", group: "Nghiên cứu đối thủ", label: "Phân tích đối thủ", description: "Tìm ý chung và cơ hội trong bài của đối thủ.", mode: "fallback", tasks: ["competitor_insights"] },
  { id: "competitor-reading", group: "Nghiên cứu đối thủ", label: "Đọc toàn bộ bài top", description: "Đọc hết nội dung các bài đang đứng top, cả nguồn nước ngoài, rồi tổng hợp ý để viết bài.", mode: "fallback", tasks: ["competitor_reading_queries", "competitor_reading_notes", "competitor_reading_synthesis"] },
  { id: "competitor-semantic", group: "Nghiên cứu đối thủ", label: "Từ khóa ngữ nghĩa", description: "Đề xuất từ khóa liên quan theo nghĩa.", mode: "fallback", tasks: ["competitor_semantic_keywords"] },
  { id: "competitor-classify", group: "Nghiên cứu đối thủ", label: "Phân loại trang", description: "Nhận biết trang đối thủ là blog, sản phẩm hay danh mục.", mode: "fallback", tasks: ["competitor_classify_pages"] },
  { id: "judge", group: "Kiểm tra chất lượng", label: "AI chấm bài", description: "Chấm kỹ bài viết theo bộ rule.", mode: "fallback", tasks: ["judge"] },
  { id: "rule-playground", group: "Kiểm tra chất lượng", label: "Thử rule", description: "Trò chuyện và tạo bài thử trong Quản lý Rule.", mode: "fallback", tasks: ["rule_playground_chat", "rule_playground_stress_test"] },
  { id: "writer-planning", group: "Viết bài", label: "Lập dàn ý bài viết", description: "Tạo và sửa dàn ý.", mode: "single", tasks: [] },
  { id: "writer-writing", group: "Viết bài", label: "Viết nội dung", description: "Viết mở bài, các mục, tiêu đề và mô tả.", mode: "single", tasks: [] },
  { id: "writer-polish", group: "Viết bài", label: "Sửa lỗi và rà bài", description: "Sửa mục vi phạm rule và rà cả bài.", mode: "single", tasks: [] },
  { id: "writer-editing", group: "Viết bài", label: "Biên tập và chat", description: "Biên tập bản nháp, chat sửa dàn ý và bài viết.", mode: "single", tasks: [] },
  { id: "writer-light", group: "Viết bài", label: "Việc ngắn", description: "FAQ, gợi ý ảnh và gợi ý link.", mode: "single", tasks: [] },
];

/** Steps run by the writer service. */
export const isWriterFeature = (id: string) => id.startsWith("writer-");

export const AiModelRefSchema = z.object({
  providerId: AiProviderIdSchema,
  model: z.string().trim().min(1).max(200),
});
export type AiModelRef = z.infer<typeof AiModelRefSchema>;

export const AiRoutesSchema = z.record(z.string(), z.array(AiModelRefSchema).max(8));
export type AiRoutes = z.infer<typeof AiRoutesSchema>;

/** Never carries the key itself, only its last characters. */
export const AiProviderDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: AiProviderKindSchema,
  baseUrl: z.string(),
  enabled: z.boolean(),
  models: z.array(z.string()),
  hasKey: z.boolean(),
  keyHint: z.string().nullable(),
  /** env: the key comes from the server's environment; saved: typed on the admin page. */
  keySource: z.enum(["env", "saved", "none"]),
  /** A saved key that can no longer be decrypted (the server's API_KEY changed). */
  keyBroken: z.boolean(),
  /** Declared in code; it can be changed or turned off, not deleted. */
  builtin: z.boolean(),
  customized: z.boolean(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type AiProviderDto = z.infer<typeof AiProviderDtoSchema>;

export const AiSettingsDtoSchema = z.object({
  providers: z.array(AiProviderDtoSchema),
  routes: AiRoutesSchema,
});
export type AiSettingsDto = z.infer<typeof AiSettingsDtoSchema>;

const baseUrl = z
  .url({ protocol: /^https?$/, error: "Base URL phải bắt đầu bằng http:// hoặc https://" })
  .max(300)
  // A key typed into the URL would be shown back in plain text.
  .refine((value) => {
    try {
      const url = new URL(value);
      return !url.username && !url.password && !url.search && !url.hash;
    } catch {
      return false;
    }
  }, "Base URL không được chứa tài khoản, tham số hay dấu #");
// Header values must be printable ASCII; a pasted key often brings a space or a line break.
const apiKey = z.string().trim().min(1).max(500).regex(/^[\x21-\x7e]+$/, "API key có ký tự không hợp lệ");
const models = z.array(z.string().trim().min(1).max(200)).max(500);

export const CreateAiProviderSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên nhà cung cấp").max(60),
  kind: AiProviderKindSchema,
  baseUrl,
  apiKey,
  models: models.default([]),
});
export type CreateAiProvider = z.input<typeof CreateAiProviderSchema>;

export const UpdateAiProviderSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  baseUrl: baseUrl.optional(),
  apiKey: apiKey.optional(),
  models: models.optional(),
  enabled: z.boolean().optional(),
});
export type UpdateAiProvider = z.infer<typeof UpdateAiProviderSchema>;

/** Header with the models picked for one run: encodeURIComponent(JSON) of `AiRunModels`. */
export const AI_MODELS_HEADER = "x-ai-models";

/** models: tried in order; reviewModels: all of them answer in the step that compares several AIs. */
export const AiRunModelsSchema = z.object({
  models: z.array(AiModelRefSchema).max(8).optional(),
  reviewModels: z.array(AiModelRefSchema).max(8).optional(),
});
export type AiRunModels = z.infer<typeof AiRunModelsSchema>;

/** What a model picker may show to everyone. */
export const AiModelOptionsSchema = z.object({
  providers: z.array(z.object({ id: z.string(), name: z.string(), models: z.array(z.string()) })),
});
export type AiModelOptions = z.infer<typeof AiModelOptionsSchema>;

export const UpdateAiRouteSchema = z.object({ models: z.array(AiModelRefSchema).max(8) });

export const AiModelListSchema = z.object({ models: z.array(z.string()) });
export const TestAiModelSchema = z.object({ model: z.string().trim().min(1).max(200) });
export const AiModelTestResultSchema = z.object({
  ok: z.boolean(),
  durationMs: z.number(),
  message: z.string(),
});
export type AiModelTestResult = z.infer<typeof AiModelTestResultSchema>;
