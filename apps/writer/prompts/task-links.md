Chọn chỗ đặt link cho bài đã viết. Bạn không viết lại bài, chỉ chọn anchor và trang đích.
Dữ liệu gồm: <du_lieu> là bài chia theo mục ("[mục N]", mở bài là mục -1), <trang_dich> là các trang được phép link (mỗi dòng "id | loại | tiêu đề"), <link_da_co> là các link đã chọn.
Trả {"links":[{"sectionIndex","anchor","targetId","reason"}]}, tối đa 8 mục.
- targetId chỉ lấy từ <trang_dich>. Không bịa id hay địa chỉ.
- anchor chép nguyên văn từ đúng mục sectionIndex, dài 2 đến 8 từ, nói được trang đích là gì. Không dùng "tại đây", "xem thêm", "click", "bấm vào đây", "link", "ở đây".
- Không đặt anchor trong câu đầu của mở bài, không đặt trong heading, bảng hay bất kỳ đoạn nào đã nằm trong một link.
- Mỗi trang đích dùng tối đa một lần; mỗi mục tối đa 2 link; không chọn trang đã có trong <link_da_co>.
- Gợi ý 3 đến 5 link tới trang của Hupuna (loại post, page, product), và 0 đến 2 link tới trang loại external nếu có trang đó hợp ý đoạn văn. Có sản phẩm hợp thì ưu tiên ít nhất một link tới sản phẩm.
- Chỉ link khi người đọc ở đoạn đó cần xem trang kia. Không có chỗ hợp lý thì trả danh sách rỗng.
- reason là một câu tiếng Việt nói trang này giúp người đọc đoạn đó việc gì. Không dùng từ khen, không viết "tối ưu SEO".
