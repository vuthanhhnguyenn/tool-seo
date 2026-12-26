<?php
/**
 * Plugin Name: Hupuna SEO Tool Bridge
 * Description: Mở REST API cho Rank Math SEO (Title, Description, Focus Keyword), CORS an toàn và trang Cài đặt để Tool SEO đẩy bản nháp bài viết bằng Mật khẩu ứng dụng.
 * Version: 1.1.0
 * Author: Hupuna SEO Team
 * Requires at least: 5.6
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) {
    exit;
}

define('HUPUNA_SEO_BRIDGE_VERSION', '1.1.0');
define('HUPUNA_SEO_BRIDGE_OPTION', 'hupuna_seo_bridge_options');
define('HUPUNA_SEO_BRIDGE_LOGS', 'hupuna_seo_bridge_logs');

/**
 * Giá trị mặc định cho cấu hình plugin.
 */
function hupuna_seo_default_options() {
    return array(
        'enabled'          => 1,
        'allowed_origins'  => "https://tool-seo-web.vercel.app\nhttp://localhost:3000\nhttp://127.0.0.1:3000",
        'force_draft'      => 1,
        'default_category' => 0,
        'enable_rank_math' => 1,
        'allow_faq_schema' => 1,
    );
}

/**
 * Đọc cấu hình hiện tại (đã hợp nhất với giá trị mặc định).
 */
function hupuna_seo_get_options() {
    $saved = get_option(HUPUNA_SEO_BRIDGE_OPTION, array());
    if (!is_array($saved)) {
        $saved = array();
    }
    return array_merge(hupuna_seo_default_options(), $saved);
}

/**
 * Làm sạch dữ liệu khi lưu trang Cài đặt.
 */
function hupuna_seo_sanitize_options($input) {
    $input   = is_array($input) ? $input : array();
    $raw_org = isset($input['allowed_origins']) ? (string) $input['allowed_origins'] : '';
    $lines   = preg_split('/\r?\n/', $raw_org);
    $clean   = array();

    if (is_array($lines)) {
        foreach ($lines as $line) {
            $origin = untrailingslashit(trim($line));
            if ($origin === '') {
                continue;
            }
            $parsed = wp_parse_url($origin);
            if (!empty($parsed['scheme']) && !empty($parsed['host']) && in_array(strtolower($parsed['scheme']), array('http', 'https'), true)) {
                $port    = isset($parsed['port']) ? ':' . (int) $parsed['port'] : '';
                $clean[] = strtolower($parsed['scheme']) . '://' . strtolower($parsed['host']) . $port;
            }
        }
    }
    $clean = array_values(array_unique($clean));

    return array(
        'enabled'          => !empty($input['enabled']) ? 1 : 0,
        'allowed_origins'  => implode("\n", $clean),
        'force_draft'      => !empty($input['force_draft']) ? 1 : 0,
        'default_category' => isset($input['default_category']) ? max(0, (int) $input['default_category']) : 0,
        'enable_rank_math' => !empty($input['enable_rank_math']) ? 1 : 0,
        'allow_faq_schema' => !empty($input['allow_faq_schema']) ? 1 : 0,
    );
}

/**
 * Kiểm tra request hiện tại có đánh dấu đến từ Tool SEO không.
 */
function hupuna_seo_is_tool_request() {
    return !empty($_SERVER['HTTP_X_HUPUNA_SEO_TOOL']) && trim((string) wp_unslash($_SERVER['HTTP_X_HUPUNA_SEO_TOOL'])) === '1';
}

/**
 * Danh sách Origin được phép gọi REST API từ trình duyệt.
 */
function hupuna_seo_allowed_origins() {
    $opts  = hupuna_seo_get_options();
    $lines = preg_split('/\r?\n/', (string) $opts['allowed_origins']);
    $list  = array();
    if (is_array($lines)) {
        foreach ($lines as $line) {
            $trimmed = untrailingslashit(trim($line));
            if ($trimmed !== '') {
                $list[] = strtolower($trimmed);
            }
        }
    }
    return apply_filters('hupuna_seo_allowed_origins', array_values(array_unique($list)));
}

/**
 * Gắn header CORS đúng Origin được phép cho các request REST API.
 */
function hupuna_seo_send_cors_headers() {
    $opts = hupuna_seo_get_options();
    if (empty($opts['enabled']) || empty($_SERVER['HTTP_ORIGIN'])) {
        return;
    }
    $origin = strtolower(untrailingslashit(sanitize_text_field(wp_unslash($_SERVER['HTTP_ORIGIN']))));
    if (!in_array($origin, hupuna_seo_allowed_origins(), true)) {
        return;
    }
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Methods: GET, POST, PUT, OPTIONS');
    header('Access-Control-Allow-Headers: Authorization, Content-Type, Content-Disposition, X-WP-Nonce, X-Hupuna-Seo-Tool');
    header('Access-Control-Expose-Headers: X-WP-Total, X-WP-TotalPages');
    header('Vary: Origin');
}

/**
 * Xử lý nhanh preflight OPTIONS cho /wp-json/.
 */
add_action('init', function () {
    $uri = isset($_SERVER['REQUEST_URI']) ? (string) wp_unslash($_SERVER['REQUEST_URI']) : '';
    if (
        isset($_SERVER['REQUEST_METHOD']) &&
        strtoupper((string) $_SERVER['REQUEST_METHOD']) === 'OPTIONS' &&
        strpos($uri, '/wp-json/') !== false
    ) {
        hupuna_seo_send_cors_headers();
        status_header(200);
        exit;
    }
}, 1);

/**
 * Đăng ký CORS, endpoint ping và bảo vệ khi plugin tạm tắt kết nối.
 */
add_action('rest_api_init', function () {
    remove_filter('rest_pre_serve_request', 'rest_send_cors_headers');
    add_filter('rest_pre_serve_request', function ($value) {
        hupuna_seo_send_cors_headers();
        return $value;
    }, 15);

    register_rest_route('hupuna-seo/v1', '/ping', array(
        'methods'             => 'GET',
        'permission_callback' => '__return_true',
        'callback'            => function () {
            $opts = hupuna_seo_get_options();
            return array(
                'ok'              => !empty($opts['enabled']),
                'enabled'         => !empty($opts['enabled']),
                'version'         => HUPUNA_SEO_BRIDGE_VERSION,
                'rankMath'        => defined('RANK_MATH_VERSION') || class_exists('RankMath'),
                'rankMathEnabled' => !empty($opts['enable_rank_math']),
                'forceDraft'      => !empty($opts['force_draft']),
                'defaultCategory' => (int) $opts['default_category'],
            );
        },
    ));
}, 15);

/**
 * Chặn đẩy bài từ Tool SEO khi công tắc kết nối đang tạm tắt.
 */
add_filter('rest_authentication_errors', function ($result) {
    if (!empty($result)) {
        return $result;
    }
    $opts = hupuna_seo_get_options();
    if (empty($opts['enabled']) && hupuna_seo_is_tool_request()) {
        return new WP_Error(
            'hupuna_seo_disabled',
            'Kết nối Tool SEO đang tạm tắt trong Cài đặt → Hupuna SEO Bridge trên WordPress.',
            array('status' => 403)
        );
    }
    return $result;
}, 20);

/**
 * Mở 3 trường meta Rank Math SEO cho REST API.
 */
add_action('init', function () {
    $opts = hupuna_seo_get_options();
    if (empty($opts['enabled']) || empty($opts['enable_rank_math'])) {
        return;
    }
    $meta_keys  = array('rank_math_title', 'rank_math_description', 'rank_math_focus_keyword');
    $post_types = array('post', 'page');

    foreach ($post_types as $post_type) {
        foreach ($meta_keys as $key) {
            register_post_meta($post_type, $key, array(
                'show_in_rest'      => true,
                'single'            => true,
                'type'              => 'string',
                'sanitize_callback' => 'sanitize_text_field',
                'auth_callback'     => function () {
                    return current_user_can('edit_posts');
                },
            ));
        }
    }
}, 20);

/**
 * Áp dụng chế độ ép Bản nháp, chuyên mục mặc định và bảo toàn FAQ JSON-LD hợp lệ cho bài đẩy từ Tool SEO.
 */
$hupuna_seo_pending_schemas = array();

add_filter('rest_pre_insert_post', function ($prepared_post, $request) use (&$hupuna_seo_pending_schemas) {
    if (!hupuna_seo_is_tool_request()) {
        return $prepared_post;
    }
    $opts = hupuna_seo_get_options();

    if (!empty($opts['force_draft'])) {
        $prepared_post->post_status = 'draft';
    }

    if (!empty($opts['default_category']) && empty($request->get_param('categories'))) {
        $prepared_post->post_category = array((int) $opts['default_category']);
    }

    // Chỉ giữ các khối JSON-LD hợp lệ (không bao giờ cho chạy JS tùy ý) cho tài khoản không có unfiltered_html.
    if (!empty($opts['allow_faq_schema']) && !current_user_can('unfiltered_html') && !empty($prepared_post->post_content)) {
        $raw = (string) $prepared_post->post_content;
        if (preg_match_all('/<script\s+type=["\']application\/ld\+json["\']\s*>(.*?)<\/script>/is', $raw, $matches)) {
            $valid_blocks = array();
            foreach ($matches[1] as $json_body) {
                $decoded = json_decode(trim($json_body), true);
                if (is_array($decoded) && json_last_error() === JSON_ERROR_NONE) {
                    $safe_json      = wp_json_encode($decoded, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    $valid_blocks[] = '<script type="application/ld+json">' . $safe_json . '</script>';
                }
            }
            if (!empty($valid_blocks)) {
                $hupuna_seo_pending_schemas = $valid_blocks;
            }
        }
    }

    return $prepared_post;
}, 10, 2);

/**
 * Gắn lại FAQ JSON-LD đã xác thực (nếu bị wp_kses lược bỏ) và ghi nhật ký 10 bài gần nhất đẩy từ Tool SEO.
 */
add_action('rest_after_insert_post', function ($post, $request, $creating) use (&$hupuna_seo_pending_schemas) {
    if (!hupuna_seo_is_tool_request()) {
        return;
    }

    if (!empty($hupuna_seo_pending_schemas) && strpos((string) $post->post_content, 'application/ld+json') === false) {
        $appended = rtrim((string) $post->post_content) . "\n" . implode("\n", $hupuna_seo_pending_schemas);
        $hupuna_seo_pending_schemas = array();
        wp_update_post(array(
            'ID'           => $post->ID,
            'post_content' => wp_slash($appended),
        ));
    } else {
        $hupuna_seo_pending_schemas = array();
    }

    $user = wp_get_current_user();
    $logs = get_option(HUPUNA_SEO_BRIDGE_LOGS, array());
    if (!is_array($logs)) {
        $logs = array();
    }
    array_unshift($logs, array(
        'post_id' => (int) $post->ID,
        'title'   => wp_strip_all_tags((string) $post->post_title),
        'status'  => (string) $post->post_status,
        'action'  => $creating ? 'Tạo mới' : 'Cập nhật',
        'user'    => $user && $user->exists() ? $user->user_login : 'unknown',
        'time'    => current_time('mysql'),
    ));
    update_option(HUPUNA_SEO_BRIDGE_LOGS, array_slice($logs, 0, 10), false);
}, 20, 3);

/**
 * Thêm liên kết "Cài đặt" ngay dưới tên plugin trong danh sách Plugin.
 */
add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
    $url = admin_url('options-general.php?page=hupuna-seo-bridge');
    array_unshift($links, '<a href="' . esc_url($url) . '">Cài đặt</a>');
    return $links;
});

/**
 * Đăng ký menu Cài đặt → Hupuna SEO Bridge.
 */
add_action('admin_menu', function () {
    add_options_page(
        'Cài đặt Hupuna SEO Tool Bridge',
        'Hupuna SEO Bridge',
        'manage_options',
        'hupuna-seo-bridge',
        'hupuna_seo_render_settings_page'
    );
});

add_action('admin_init', function () {
    register_setting(
        'hupuna_seo_bridge_group',
        HUPUNA_SEO_BRIDGE_OPTION,
        array('sanitize_callback' => 'hupuna_seo_sanitize_options')
    );
});

/**
 * Giao diện trang Cài đặt trong WP Admin.
 */
function hupuna_seo_render_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }
    $opts           = hupuna_seo_get_options();
    $site_url       = untrailingslashit(home_url());
    $has_rank_math  = defined('RANK_MATH_VERSION') || class_exists('RankMath');
    $rank_math_ver  = defined('RANK_MATH_VERSION') ? ' (v' . RANK_MATH_VERSION . ')' : '';
    $app_pass_url   = admin_url('authorize-application.php?app_name=Tool+SEO');
    $logs           = get_option(HUPUNA_SEO_BRIDGE_LOGS, array());
    if (!is_array($logs)) {
        $logs = array();
    }
    ?>
    <div class="wrap">
        <h1>Hupuna SEO Tool Bridge <small style="font-weight:normal;color:#646970;">v<?php echo esc_html(HUPUNA_SEO_BRIDGE_VERSION); ?></small></h1>
        <p>Cấu hình kết nối để Tool SEO đẩy bài viết (ảnh, nội dung, Rank Math SEO và FAQ Schema) trực tiếp vào WordPress bằng Mật khẩu ứng dụng.</p>

        <div style="background:#fff;border:1px solid #c3c4c7;border-radius:4px;padding:16px 20px;margin:16px 0;max-width:860px;">
            <h2 style="margin-top:0;">Trạng thái &amp; Kết nối nhanh</h2>
            <table class="form-table" role="presentation" style="margin:0;">
                <tr>
                    <th scope="row">Trạng thái hệ thống</th>
                    <td>
                        <span style="margin-right:16px;color:<?php echo is_ssl() ? '#007017' : '#b32d2e'; ?>;">
                            <?php echo is_ssl() ? '✓ HTTPS đang bật' : '✕ Chưa bật HTTPS (Mật khẩu ứng dụng yêu cầu HTTPS)'; ?>
                        </span>
                        <span style="margin-right:16px;color:<?php echo $has_rank_math ? '#007017' : '#996800'; ?>;">
                            <?php echo $has_rank_math ? '✓ Rank Math SEO đã cài' . esc_html($rank_math_ver) : '⚠ Chưa cài Rank Math SEO'; ?>
                        </span>
                        <span style="color:<?php echo !empty($opts['enabled']) ? '#007017' : '#b32d2e'; ?>;">
                            <?php echo !empty($opts['enabled']) ? '✓ Đang cho phép nhận bài' : '✕ Đang tạm khóa'; ?>
                        </span>
                    </td>
                </tr>
                <tr>
                    <th scope="row">Địa chỉ Website</th>
                    <td>
                        <input type="text" id="hupuna-seo-site-url" value="<?php echo esc_attr($site_url); ?>" readonly class="regular-text code" />
                        <button type="button" class="button" onclick="navigator.clipboard && navigator.clipboard.writeText(document.getElementById('hupuna-seo-site-url').value); this.textContent='Đã copy';">Copy</button>
                        <a href="<?php echo esc_url($app_pass_url); ?>" class="button button-secondary" style="margin-left:6px;">Tạo Mật khẩu ứng dụng cho Tool SEO ↗</a>
                    </td>
                </tr>
            </table>
        </div>

        <form method="post" action="options.php" style="background:#fff;border:1px solid #c3c4c7;border-radius:4px;padding:16px 20px;max-width:860px;">
            <?php settings_fields('hupuna_seo_bridge_group'); ?>
            <h2 style="margin-top:0;">Cấu hình nhận bài từ Tool SEO</h2>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row">Bật kết nối Tool SEO</th>
                    <td>
                        <label>
                            <input type="checkbox" name="<?php echo esc_attr(HUPUNA_SEO_BRIDGE_OPTION); ?>[enabled]" value="1" <?php checked(1, (int) $opts['enabled']); ?> />
                            Cho phép Tool SEO gọi REST API để đẩy ảnh và bài viết lên website này
                        </label>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="hupuna_allowed_origins">Tên miền Tool được phép (CORS)</label></th>
                    <td>
                        <textarea id="hupuna_allowed_origins" name="<?php echo esc_attr(HUPUNA_SEO_BRIDGE_OPTION); ?>[allowed_origins]" rows="4" class="large-text code"><?php echo esc_textarea((string) $opts['allowed_origins']); ?></textarea>
                        <p class="description">Mỗi dòng một địa chỉ (không có dấu <code>/</code> ở cuối). Ví dụ: <code>https://tool-seo-web.vercel.app</code>, <code>http://localhost:3000</code>.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">Chế độ an toàn</th>
                    <td>
                        <label>
                            <input type="checkbox" name="<?php echo esc_attr(HUPUNA_SEO_BRIDGE_OPTION); ?>[force_draft]" value="1" <?php checked(1, (int) $opts['force_draft']); ?> />
                            <strong>Luôn ép lưu thành Bản nháp (Draft)</strong> — không cho phép đăng công khai trực tiếp từ Tool SEO
                        </label>
                        <p class="description">Khuyên bật: mọi bài đẩy từ Tool sẽ nằm ở mục Bản nháp để biên tập viên rà lại rồi mới bấm Đăng.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="hupuna_default_cat">Chuyên mục mặc định</label></th>
                    <td>
                        <?php
                        wp_dropdown_categories(array(
                            'name'              => HUPUNA_SEO_BRIDGE_OPTION . '[default_category]',
                            'id'                => 'hupuna_default_cat',
                            'selected'          => (int) $opts['default_category'],
                            'hide_empty'        => 0,
                            'show_option_none'  => '— Theo mặc định của WordPress —',
                            'option_none_value' => '0',
                            'orderby'           => 'name',
                        ));
                        ?>
                        <p class="description">Tool SEO sẽ tự chọn sẵn chuyên mục này khi bạn mở khung Đẩy bài.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">Rank Math &amp; Schema FAQ</th>
                    <td>
                        <fieldset>
                            <label style="display:block;margin-bottom:8px;">
                                <input type="checkbox" name="<?php echo esc_attr(HUPUNA_SEO_BRIDGE_OPTION); ?>[enable_rank_math]" value="1" <?php checked(1, (int) $opts['enable_rank_math']); ?> />
                                Tự động ghi 3 trường Rank Math SEO (<code>Title</code>, <code>Description</code>, <code>Focus Keyword</code>)
                            </label>
                            <label style="display:block;">
                                <input type="checkbox" name="<?php echo esc_attr(HUPUNA_SEO_BRIDGE_OPTION); ?>[allow_faq_schema]" value="1" <?php checked(1, (int) $opts['allow_faq_schema']); ?> />
                                Giữ nguyên khối Schema FAQ (<code>application/ld+json</code> hợp lệ) cả khi tài khoản Biên tập viên đẩy bài
                            </label>
                        </fieldset>
                    </td>
                </tr>
            </table>
            <?php submit_button('Lưu cài đặt'); ?>
        </form>

        <div style="background:#fff;border:1px solid #c3c4c7;border-radius:4px;padding:16px 20px;margin:16px 0;max-width:860px;">
            <h2 style="margin-top:0;">10 bài gần nhất đẩy từ Tool SEO</h2>
            <?php if (empty($logs)) : ?>
                <p style="color:#646970;">Chưa có bài viết nào được đẩy từ Tool SEO.</p>
            <?php else : ?>
                <table class="widefat striped">
                    <thead>
                        <tr>
                            <th>ID</th>
                            <th>Tiêu đề</th>
                            <th>Thao tác</th>
                            <th>Trạng thái</th>
                            <th>Tài khoản</th>
                            <th>Thời gian</th>
                        </tr>
                    </thead>
                    <tbody>
                        <?php foreach ($logs as $row) : ?>
                            <?php $edit_link = get_edit_post_link((int) $row['post_id']); ?>
                            <tr>
                                <td>#<?php echo (int) $row['post_id']; ?></td>
                                <td>
                                    <?php if ($edit_link) : ?>
                                        <a href="<?php echo esc_url($edit_link); ?>"><strong><?php echo esc_html((string) $row['title']); ?></strong></a>
                                    <?php else : ?>
                                        <?php echo esc_html((string) $row['title']); ?>
                                    <?php endif; ?>
                                </td>
                                <td><?php echo esc_html((string) ($row['action'] ?? 'Đẩy bài')); ?></td>
                                <td><code><?php echo esc_html((string) $row['status']); ?></code></td>
                                <td><?php echo esc_html((string) $row['user']); ?></td>
                                <td><?php echo esc_html((string) $row['time']); ?></td>
                            </tr>
                        <?php endforeach; ?>
                    </tbody>
                </table>
            <?php endif; ?>
        </div>
    </div>
    <?php
}
