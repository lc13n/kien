# P7: hệ gợi ý sản phẩm và chống gian lận (16/11/2026)

**Trạng thái:**

- **Phần A, gợi ý sản phẩm: ĐÃ CHỐT VÀ ĐÃ CODE** (chủ đồ án chốt 16/11/2026, nhánh `feat/REC-goi-y-san-pham`). API ở `docs/api/README.md` mục 7b, bảng ở `docs/erd/README.md` (Gợi ý sản phẩm (P7)). Những chỗ code khác bản thiết kế ban đầu ghi ở mục 2.8.
- **Phần B, chống gian lận: ĐÃ CHỐT VÀ ĐÃ CODE** (chủ đồ án chốt 16/11/2026, nhánh `feat/RSK-chong-gian-lan`). API ở `docs/api/README.md` mục 7c, sự kiện ở `docs/api/events.md` mục 7c, cột ở `docs/erd/README.md` (Kiểm tra đơn). Chỗ khác thiết kế ghi ở mục 3.9.

Hai phần này trước đây nằm ở "lộ trình phát triển tiếp" (kế hoạch mục 11); chủ đồ án đã đưa phần A vào phạm vi.

Nguyên tắc chung của cả hai phần:

- **Dùng luật và thống kê, không dùng học máy (ML).** Dữ liệu demo quá nhỏ để huấn luyện mô hình, và luật thì giải thích được từng kết quả trước hội đồng.
- **Không thêm service, không thêm thư viện lớn, không thêm hạ tầng.** Gợi ý nằm trong marketplace-service, chống gian lận nằm trong approval-service, đều chỉ dùng PostgreSQL và pg-boss có sẵn.
- **Mọi kết quả đều kèm lý do đọc được**: gợi ý thì có nhãn "Vì bạn đã xem…", đơn bị giữ thì có bảng luật đã chạm và số điểm.
- **Mọi con số là cấu hình** trong bảng `settings`, admin sửa ở trang Cấu hình chính sách.

## 1. Cần chủ đồ án chốt

Đã trả lời hết ngày 16/11/2026: câu 1 (làm cả hai, gợi ý trước), câu 2 (a: vẫn chờ admin duyệt), câu 3 (a: thêm khối `risk`), câu 4 (đồng ý), câu 5 (a), câu 6 (a), câu 7 (a: không dùng IP), câu 8 (a).

| # | Câu hỏi | Phương án | Đề xuất |
| --- | --- | --- | --- |
| 1 | Có đưa hai phần này vào phạm vi (gọi là P7) không? | (a) Cả hai. (b) Chỉ gợi ý. (c) Chỉ chống gian lận. (d) Không làm. | (a), làm gợi ý trước |
| 2 | Đơn có điểm rủi ro rất cao thì xử lý thế nào? | (a) Vẫn chờ admin duyệt, gắn nhãn đỏ "Rủi ro cao" và đưa lên đầu hàng chờ. (b) Hệ thống tự từ chối. (c) Buộc người mua trả trước thay vì COD. | (a): giữ đúng tinh thần "hệ thống không tự quyết" của FLOW-03 |
| 3 | Sự kiện `order.placed` thêm khối `risk` (tùy chọn, bản cũ không có vẫn chạy)? Đây là đổi hợp đồng sự kiện giữa marketplace và approval. | (a) Thêm. (b) Không thêm, chỉ làm các luật dùng dữ liệu đã có. | (a) |
| 4 | Bảng và cột mới ngoài khung `docs/erd` (danh sách ở mục 2.4 và 3.5): market_db thêm 1 bảng và 2 cột, approval_db thêm 8 cột, không thêm bảng. | (a) Đồng ý. (b) Sửa lại. | (a) |
| 5 | "Sản phẩm vừa xem" lưu ở đâu? | (a) Trong trình duyệt (localStorage), không thêm bảng, khách chưa đăng nhập cũng có. (b) Bảng `product_views` ở backend, đồng bộ giữa các máy. | (a) |
| 6 | Thêm khối "Gợi ý hôm nay" và "Sản phẩm vừa xem" vào trang chủ? Trang chủ đã chốt theo `HK-Shop-Homepage-Sections/`. | (a) Thêm ở cuối trang, dưới các khối đã chốt. (b) Không đụng trang chủ, chỉ gợi ý ở trang sản phẩm và giỏ hàng. | (a) |
| 7 | Có dùng địa chỉ IP làm tín hiệu không? | (a) Không: nhiều người chung một IP (ký túc xá, công ty) dễ bắt nhầm. (b) Có, điểm thấp. | (a), chỉ dùng mã thiết bị |
| 8 | Dữ liệu demo: thêm khoảng 40 người mua và 300 đơn hoàn tất **giả** có quy luật để gợi ý có thứ mà học? | (a) Thêm vào `pnpm seed:demo`, ghi rõ là demo. (b) Không. | (a): không có thì "Thường được mua cùng" trống |

## 2. Phần A: hệ gợi ý sản phẩm (marketplace-service)

### 2.1. Hiện có gì

- Trang sản phẩm có hàng "Sản phẩm liên quan" nhưng chỉ lọc **cùng danh mục** (`apps/web/src/pages/catalog/product.tsx:308`), không xét giá hay độ gần.
- Sắp xếp "Bán chạy" theo `products.sold_count` (cộng dồn từ trước tới nay, hàng cũ luôn thắng hàng mới).
- Dữ liệu dùng được: `order_items` (ai mua gì, mua cùng gì), `product_likes`, `shop_follows`, `cart_items`, `reviews`.
- Chưa có: lượt xem sản phẩm, quan hệ giữa các sản phẩm.

### 2.2. Chức năng

| Mã | Chức năng | Ai dùng | Xong khi |
| --- | --- | --- | --- |
| REC-01 | Bán chạy gần đây | Người mua | Có số bán 30 ngày của từng sản phẩm, job cập nhật mỗi đêm; sắp xếp "Bán chạy" và phần bù của REC-05 dùng số này. |
| REC-02 | Sản phẩm tương tự | Người mua | Trang sản phẩm hiện hàng cùng danh mục, giá gần, ưu tiên bán chạy và sao cao; thay hàng "Sản phẩm liên quan" hiện tại. |
| REC-03 | Thường được mua cùng | Người mua | Job mỗi đêm tính từ đơn hoàn tất; trang sản phẩm và giỏ hàng hiện hàng "Thường được mua cùng"; không có dữ liệu thì ẩn hàng. |
| REC-04 | Phụ kiện đi kèm | Người mua, admin | Admin gắn danh mục phụ kiện cho một danh mục (Điện thoại → Ốp lưng, Sạc cáp, Tai nghe); trang sản phẩm hiện hàng "Phụ kiện đi kèm". |
| REC-05 | Gợi ý hôm nay (riêng từng người) | Người mua, khách | Trang chủ hiện danh sách gợi ý kèm lý do; khách chưa đăng nhập vẫn có gợi ý theo sản phẩm vừa xem; không có tín hiệu nào thì hiện hàng bán chạy. |
| REC-06 | Đo chất lượng gợi ý | Nhóm làm đồ án | Có script in ra tỉ lệ đoán trúng (Hit-rate@10) của bộ gợi ý so với cách "chỉ hiện hàng bán chạy"; số liệu đưa vào báo cáo. |

### 2.3. Cách tính

**REC-01 Bán chạy gần đây.** `sold_recent` = tổng số lượng trong các đơn con đã hoàn tất 30 ngày gần nhất. Đơn bị hủy, bị từ chối ở bước kiểm tra đơn không được tính, nên đơn gian lận bị chặn không làm bẩn bảng xếp hạng.

**REC-02 Tương tự.** Tính ngay lúc đọc, không cần bảng:

1. Lọc: cùng danh mục cấp 2, đang bán, còn hàng, shop đang hoạt động, giá thấp nhất nằm trong khoảng ±30% giá sản phẩm đang xem (cấu hình).
2. Xếp theo: giá càng gần càng trước, rồi tới `sold_recent`, rồi sao trung bình.
3. Không đủ 6 món thì nới ra cả danh mục (bỏ điều kiện giá).

**REC-03 Thường được mua cùng.** Job đêm xét các đơn con hoàn tất trong 180 ngày:

- Hai sản phẩm A, B được tính là "mua cùng" khi cùng một người mua chúng **trong cùng một đơn tổng**, hoặc **cách nhau không quá 14 ngày** (đồ điện tử hay mua phụ kiện sau vài hôm).
- Điểm = `số người mua cả A và B / căn(số người mua A × số người mua B) × 1000`, lưu số nguyên. Chia như vậy để món ai cũng mua (ví dụ cáp sạc) không dính vào mọi sản phẩm.
- Chỉ giữ cặp có từ 2 người mua trở lên, mỗi sản phẩm giữ 20 cặp điểm cao nhất.
- Job xóa và ghi lại toàn bộ bảng `product_relations` trong một transaction.

**REC-04 Phụ kiện đi kèm.** Lấy danh mục phụ kiện của danh mục sản phẩm (không có thì lấy của danh mục cha), hiện các món bán chạy nhất trong đó. Đây là điểm riêng của sàn đồ điện tử: mua điện thoại xong thì gợi ý ốp và sạc, không gợi ý thêm điện thoại.

**REC-05 Gợi ý hôm nay.** Ba bước, tất cả là SQL có index, không cần tính trước cho từng người:

1. **Gom tín hiệu** (tối đa 20 món gần nhất mỗi loại):

   | Tín hiệu | Nguồn | Trọng số |
   | --- | --- | --- |
   | Đang trong giỏ | `cart_items` | 4 |
   | Vừa xem | web gửi kèm danh sách mã sản phẩm (lưu ở trình duyệt) | 3 |
   | Đã thả tim | `product_likes` | 3 |
   | Đã mua trong 90 ngày | `order_items` | 2 |
   | Shop đang theo dõi | `shop_follows` | 1 |

2. **Lấy ứng viên** từ mỗi tín hiệu:
   - Vừa xem, thả tim: hàng tương tự (REC-02) và hàng mua cùng (REC-03).
   - Trong giỏ, đã mua: hàng mua cùng (REC-03) và phụ kiện (REC-04). **Không** gợi ý hàng tương tự món đã mua.
   - Shop theo dõi: sản phẩm mới và bán chạy của shop.
3. **Chấm điểm và lọc**: điểm = tổng (trọng số tín hiệu × độ mạnh quan hệ) + một phần nhỏ theo `sold_recent`. Bỏ món đã mua trong 90 ngày, món đang trong giỏ, món hết hàng, shop bị đình chỉ. Mỗi danh mục tối đa 4 món, mỗi shop tối đa 3 món để danh sách không toàn một loại. Thiếu thì bù bằng hàng bán chạy.

Mỗi món trả về kèm lý do của tín hiệu đóng góp nhiều điểm nhất: "Vì bạn đã xem iPhone 15", "Thường mua cùng AirPods Pro", "Phụ kiện cho Galaxy S24", "Từ shop bạn theo dõi", "Đang bán chạy".

**REC-06 Đo chất lượng.** Với mỗi người mua có từ 2 đơn: giấu món mua sau cùng, cho bộ gợi ý đoán từ các món trước đó, đếm số lần món bị giấu nằm trong 10 gợi ý đầu. So với cách chỉ hiện 10 món bán chạy nhất.

### 2.4. Dữ liệu (market_db)

| Thay đổi | Chi tiết |
| --- | --- |
| Bảng mới `product_relations` | `product_id`, `related_id`, `kind` (hiện chỉ có `BOUGHT_TOGETHER`), `score` (số nguyên), `updated_at`. Khóa chính (`product_id`, `kind`, `related_id`). Job đêm ghi, API chỉ đọc. |
| Cột mới `products.sold_recent` | Số bán 30 ngày, mặc định 0, job đêm cập nhật. |
| Cột mới `categories.accessory_category_ids` | Mảng mã danh mục phụ kiện (gộp thành cột thay vì thêm bảng nối). |

Không có bảng lượt xem nếu chốt phương án (a) ở câu 5.

### 2.5. API (`/api/market/v1`)

| API | Quyền | Trả về |
| --- | --- | --- |
| `GET /products/:id/recommendations` | Công khai | `{ similar, boughtTogether, accessories }`, mỗi hàng tối đa 12 thẻ sản phẩm (cùng dạng thẻ của trang danh mục). |
| `GET /recommendations/home?seen=<mã>,<mã>&limit=24` | Công khai, có đăng nhập thì dùng thêm tín hiệu của tài khoản | Danh sách `{ product, reason: { type, text } }`. `seen` tối đa 20 mã. |
| `GET /recommendations/cart` | Đăng nhập | Hàng "Mua kèm" tính từ các món trong giỏ. |
| `PUT /admin/categories/:id/accessories` | Bộ quyền `SYSTEM` | Gắn danh mục phụ kiện; ghi nhật ký admin. |
| `POST /admin/recommendations/rebuild` | Bộ quyền `SYSTEM` | Chạy job tính lại ngay (dùng khi demo); ghi nhật ký admin. |

Sắp xếp `best_selling` của API tìm kiếm chuyển sang dùng `sold_recent`, hòa thì xét `sold_count`.

### 2.6. Job và cấu hình

- Job pg-boss `rec-rebuild`, chạy 03:00 mỗi đêm (giờ Việt Nam), nhiều pod vẫn chỉ một pod chạy: cập nhật `sold_recent`, tính lại `product_relations`.
- Cấu hình thêm vào `settings` của marketplace: số ngày tính bán chạy (30), số ngày xét mua cùng (180), khoảng cách tối đa giữa hai lần mua (14 ngày), biên độ giá của hàng tương tự (30%), số người mua tối thiểu của một cặp (2).
- Hàng bán chạy dùng để bù được giữ trong bộ nhớ của từng pod 5 phút (Redis chỉ dành cho Socket.IO theo luật kiến trúc).
- Kết quả công khai (gợi ý trang sản phẩm theo từng sản phẩm; gợi ý trang chủ của khách chưa đăng nhập theo danh sách vừa xem) được giữ trong bộ nhớ của từng pod 1 phút, tối đa 2.000 mục mỗi loại; nhiều lượt cùng lúc hỏi một khóa chỉ tính một lần. Người đã đăng nhập luôn tính mới. Hàng vừa ngừng bán có thể còn hiện tối đa 1 phút; bấm "Tính lại gợi ý" thì bỏ hết kết quả đang giữ.
- Web chỉ gọi `GET /recommendations/home` khi người xem cuộn tới gần khối gợi ý (cách 600px), không gọi ngay lúc mở trang chủ.

### 2.7. Giao diện

| Trang | Thay đổi |
| --- | --- |
| Trang sản phẩm | "Sản phẩm liên quan" đổi nguồn sang REC-02 và đổi tên thành "Sản phẩm tương tự". Thêm hai hàng "Thường được mua cùng", "Phụ kiện đi kèm". Hàng nào rỗng thì ẩn (thành phần `ProductRow` đã làm sẵn việc này). |
| Giỏ hàng | Thêm hàng "Mua kèm" ở dưới. |
| Trang chủ (nếu chốt câu 6a) | Cuối trang: "Sản phẩm vừa xem" (cuộn ngang) và "Gợi ý hôm nay" (lưới, nút Xem thêm). Thẻ sản phẩm có dòng lý do nhỏ phía trên tên. |
| Quản trị › Danh mục | Ô chọn "Danh mục phụ kiện đi kèm". |

Web lưu 20 mã sản phẩm vừa xem ở trình duyệt, có `try/catch` để trang vẫn chạy khi trình duyệt chặn lưu trữ.

### 2.8. Đã làm: khác bản thiết kế ở đâu, kết quả đo

Khác so với các mục 2.3–2.7 ở trên:

| Chỗ | Thiết kế ban đầu | Đã làm | Lý do |
| --- | --- | --- | --- |
| Bảng `product_relations` | `score` | Thêm cột `buyers` (số người mua cả hai) | Dùng để xếp khi bằng điểm và để giải thích con số khi demo |
| Gắn phụ kiện | API riêng `PUT /admin/categories/:id/accessories`, bộ quyền `SYSTEM` | Thêm trường `accessoryCategoryIds` vào `PATCH /admin/categories/{id}` có sẵn, bộ quyền `MODERATION` | Danh mục vốn do admin Kiểm duyệt quản lý; không cần thêm API |
| Nút tính lại | Bộ quyền `SYSTEM` | `MODERATION`, nút nằm ở trang Danh mục | Cùng người, cùng trang với việc gắn phụ kiện |
| "Gợi ý hôm nay" | Lưới có Xem thêm | Hiện 20 món, Xem thêm thì 40 | |
| Dữ liệu demo | ~40 người mua, 300 đơn | 60 khách demo, khoảng 230 đơn; các lần mua sắm của một khách cách nhau 25–55 ngày | Lần chạy đầu cho phép hai lần mua sắm gần nhau, sinh cặp sai kiểu "sạc Samsung mua cùng iPhone" |

Đơn demo chỉ nằm ở marketplace (không phát sự kiện), nên payment-service không biết, seller không có tiền của các đơn này; chúng vẫn hiện trong danh sách đơn và báo cáo của 2 shop demo với tên người mua "Khách demo NN".

**Kết quả REC-06** trên dữ liệu demo (`pnpm --filter @san/marketplace-service eval:recommendations`, 16/11/2026, chạy trên database dev của một thành viên nên có thêm vài đơn thật):

| Nhóm người được đo | Số người | Bộ gợi ý (mua cùng + phụ kiện) | Chỉ hiện hàng bán chạy |
| --- | --- | --- | --- |
| Tất cả người có từ 2 đơn | 49 | 38,8% | 34,7% |
| Đơn cuối mua tiếp trong 14 ngày (đồ đi kèm) | 17 | **88,2%** | 76,5% |
| Đơn cuối là lần mua sắm mới | 32 | 12,5% | 12,5% |

Cách đọc khi bảo vệ: bộ gợi ý hơn rõ ở đúng việc nó được làm ra (gợi ý đồ đi kèm sau khi mua). Với lần mua sắm mới không liên quan tới lịch sử (ví dụ đã mua laptop, lần sau mua máy chơi game), không cách nào đoán được nên hai bên bằng nhau. Con số chỉ chứng minh thuật toán tìm lại được quy luật cài trong dữ liệu demo, không chứng minh hiệu quả với người dùng thật (mục 7).

## 3. Phần B: chống gian lận (approval-service)

### 3.1. Hiện có gì

- **RSK-01** (`services/approval-service/src/order-checks/`): nhận `order.placed`, chạy 2 luật (đơn tổng ≥ 10 triệu, đơn COD ≥ 3 triệu). Chạm luật thì chờ admin bộ quyền `FINANCE` duyệt, quá 24 giờ thì đơn tự hủy. Admin là người mua hoặc chủ shop trong đơn thì không được duyệt. Có nhật ký admin.
- Trang chi tiết đã hiện lịch sử người mua (số đơn, tổng tiền, số lần bị từ chối).
- user-service khóa đăng nhập 15 phút sau 5 lần sai mật khẩu. Voucher có giới hạn số lần dùng mỗi tài khoản (`per_user_limit`). Đánh giá chỉ viết được sau khi đơn hoàn tất.
- Chưa có: chấm điểm, phát hiện nhiều tài khoản của cùng một người, phát hiện seller tự mua hàng shop mình, lịch sử bom hàng.

### 3.2. Các kiểu gian lận nhắm tới

| Kiểu | Mô tả | Luật bắt |
| --- | --- | --- |
| Bom hàng COD | Đặt COD rồi không nhận, sàn chịu phí ship hai chiều | `COD_FAIL_HISTORY`, `NEW_BUYER` |
| Lách voucher | Một người lập nhiều tài khoản để dùng lại voucher sàn | `LINKED_ACCOUNTS`, `VOUCHER_REUSE` |
| Seller tự mua | Chủ shop dùng tài khoản phụ mua hàng shop mình để tăng lượt bán, tự đánh giá, rút tiền voucher sàn | `SELF_DEALING` |
| Gom hàng | Một đơn mua rất nhiều cùng một món | `BULK_QTY` |
| Đặt dồn dập | Nhiều đơn trong thời gian ngắn | `VELOCITY` |
| Lạm dụng trả hàng | Tỉ lệ trả hàng cao bất thường | `HIGH_RETURN` |

### 3.3. Chức năng

| Mã | Chức năng | Ai dùng | Xong khi |
| --- | --- | --- | --- |
| RSK-02 | Chấm điểm rủi ro đơn | Hệ thống | Mỗi đơn có điểm và danh sách luật đã chạm kèm số điểm, lý do; đơn đủ điểm thì chờ admin duyệt; 2 luật cũ của RSK-01 chạy y như trước. |
| RSK-03 | Lịch sử người mua | Hệ thống | approval-service tự đếm số đơn hoàn tất, giao thất bại, trả hàng của từng người mua từ các sự kiện có sẵn; không đọc database của service khác. |
| RSK-04 | Tài khoản liên kết và tự mua | Hệ thống | Phát hiện nhiều tài khoản dùng chung số điện thoại nhận hàng, địa chỉ hoặc thiết bị; phát hiện người mua trùng thông tin với chủ shop trong đơn. |
| RSK-05 | Màn hình admin | Admin `FINANCE`, `SYSTEM` | Hàng chờ duyệt hiện điểm và nhãn mức rủi ro; trang chi tiết hiện bảng luật đã chạm, lịch sử người mua, các tài khoản liên kết; trang Cấu hình chính sách sửa được điểm từng luật. |

Để sau, không nằm trong P7 (ghi lại để không quên): giới hạn số lần gọi đăng nhập/đăng ký theo IP ở user-service (cần thư viện mới), giữ lệnh rút tiền đầu tiên sau khi đổi tài khoản ngân hàng ở payment-service, tự chặn COD với người mua bom hàng nhiều lần.

### 3.4. Luật và điểm

Có hai loại luật:

- **Luật cứng** (giữ nguyên quyết định FLOW-03 số 2): chạm là chờ admin duyệt, không phụ thuộc điểm.
- **Luật điểm**: cộng điểm; tổng điểm từ ngưỡng duyệt trở lên thì chờ admin duyệt.

| Mã luật | Loại | Điều kiện | Điểm mặc định |
| --- | --- | --- | --- |
| `TOTAL` | Cứng | Đơn tổng ≥ 10.000.000đ (đã có) | |
| `COD` | Cứng | Đơn COD ≥ 3.000.000đ (đã có) | |
| `SELF_DEALING` | Điểm | Số điện thoại nhận hoặc địa chỉ nhận trùng với shop trong đơn; hoặc thiết bị đặt đơn từng được chủ shop đó dùng để đặt hàng | 60 |
| `COD_FAIL_HISTORY` | Điểm | Đơn COD, và người mua có từ 2 đơn con giao thất bại trong 90 ngày | 40 |
| `VOUCHER_REUSE` | Điểm | Đơn dùng voucher sàn, và mã voucher đó đã được một tài khoản khác có cùng số điện thoại nhận hoặc cùng thiết bị dùng | 40 |
| `LINKED_ACCOUNTS` | Điểm | Số điện thoại nhận hoặc thiết bị đã xuất hiện ở đơn của từ 2 tài khoản khác trong 30 ngày | 30 |
| `VELOCITY` | Điểm | Cùng tài khoản hoặc cùng thiết bị có từ 3 đơn trong 60 phút | 25 |
| `NEW_BUYER` | Điểm | Người mua chưa có đơn hoàn tất nào, và đơn ≥ 2.000.000đ | 20 |
| `HIGH_RETURN` | Điểm | Có từ 5 đơn hoàn tất, và trên 30% số đơn có trả hàng được hoàn tiền | 20 |
| `BULK_QTY` | Điểm | Một dòng hàng có số lượng ≥ 5 | 15 |

Ngưỡng mặc định: **từ 40 điểm thì chờ admin duyệt**, **từ 80 điểm gắn nhãn "Rủi ro cao"** và đưa lên đầu hàng chờ (theo câu 2a). Một luật đặt điểm 0 là tắt luật đó.

Ví dụ: tài khoản mới đặt đơn COD 2,5 triệu (`NEW_BUYER` 20 điểm) thì qua. Cũng đơn đó nhưng số điện thoại nhận đã dùng cho 3 tài khoản khác (`LINKED_ACCOUNTS` 30) thì 50 điểm, chờ duyệt. Thêm việc mã voucher sàn đã được tài khoản anh em dùng (`VOUCHER_REUSE` 40) thì 90 điểm, rủi ro cao.

Lưu ý khi trình bày: `NEW_BUYER` dùng "chưa có đơn hoàn tất" thay cho "tài khoản mới tạo" vì approval-service tự biết điều này, không phải hỏi user-service; nó cũng là dấu hiệu sát hơn (tài khoản lập đã lâu nhưng chưa mua gì vẫn là người mua mới).

### 3.5. Dữ liệu

**Sự kiện `order.placed` thêm khối `risk` tùy chọn** (bản cũ không có thì approval coi như không có tín hiệu, chỉ chạy các luật còn lại):

```ts
risk?: {
  /** Mã băm số điện thoại nhận, địa chỉ nhận, thiết bị đặt đơn; null nếu không có */
  phoneHash: string | null;
  addressHash: string | null;
  deviceHash: string | null;
  /** Mã voucher sàn của đơn; null nếu không dùng */
  platformVoucherCode: string | null;
  /** Mã băm số điện thoại và địa chỉ lấy hàng của từng shop trong đơn */
  shops: { shopId: string; phoneHash: string | null; addressHash: string | null }[];
} | null;
```

- **Chỉ gửi mã băm**, không gửi số điện thoại hay địa chỉ thô sang service khác. Băm bằng HMAC-SHA256 với khóa `RISK_HASH_SECRET` trong `.env` của marketplace (là bí mật, không commit). Số điện thoại chuẩn hóa về dãy số; địa chỉ = mã phường/xã + phần chữ đã bỏ dấu, bỏ khoảng trắng, viết thường.
- **Mã thiết bị**: web tạo một mã ngẫu nhiên, lưu ở trình duyệt, gửi kèm header `X-Device-Id` khi đặt hàng. Marketplace băm rồi đưa vào sự kiện ngay trong transaction tạo đơn, không lưu vào market_db. Người gian lận xóa được mã này, nên đây là tín hiệu phụ; số điện thoại và địa chỉ nhận hàng mới là tín hiệu chính vì muốn nhận hàng thì phải khai thật.

**approval_db: không thêm bảng, thêm 8 cột vào `order_checks`:**

| Cột | Ý nghĩa |
| --- | --- |
| `risk_score` | Tổng điểm lúc kiểm, mặc định 0 |
| `phone_hash`, `address_hash`, `device_hash` | Chép từ sự kiện, có index từng cột để đếm số tài khoản dùng chung |
| `voucher_code` | Mã voucher sàn của đơn |
| `completed_count`, `delivery_failed_count`, `returned_count` | Số đơn con của đơn này đã hoàn tất, giao thất bại, trả hàng được hoàn tiền |

Cột `rules_hit` (JSON, đã có) mở rộng mỗi phần tử thành `{ rule, points, detail }`, ví dụ `{ "rule": "LINKED_ACCOUNTS", "points": 30, "detail": "Số điện thoại nhận đã dùng cho 3 tài khoản khác trong 30 ngày" }`. Thêm index (`buyer_id`, `created_at`).

**RSK-03 không cần bảng thống kê riêng.** Ba sự kiện có sẵn đều mang `orderId`, approval tìm ra hồ sơ kiểm tra của đơn và cộng vào cột đếm:

| Sự kiện (marketplace đã phát) | Cộng vào |
| --- | --- |
| `shop_order.completed` | `completed_count` |
| `shop_order.delivery_failed` | `delivery_failed_count` |
| `return.resolved` có `outcome = REFUND` | `returned_count` |

Lịch sử của một người mua = cộng các cột này trên những hồ sơ có cùng `buyer_id` trong khoảng thời gian cần xét. Inbox bảo đảm mỗi sự kiện chỉ cộng một lần. GHN làm mất hàng đi theo sự kiện khác (`shop_order.incident_confirmed`) nên không bị tính oan cho người mua.

### 3.6. Luồng xử lý

```mermaid
flowchart TD
  A[Người mua bấm Đặt hàng] --> B[marketplace tạo đơn, phát order.placed kèm khối risk]
  B --> C[approval nhận sự kiện]
  C --> D[Lấy lịch sử người mua và các hồ sơ có cùng mã băm]
  D --> E[Chấm điểm: hàm thuần scoreOrder]
  E --> F{Chạm luật cứng hoặc điểm từ 40?}
  F -- Không --> G[PASSED, phát order_check.decided]
  F -- Có --> H[PENDING, vào hàng chờ admin kèm điểm và lý do]
  H --> I{Admin FINANCE}
  I -- Duyệt --> G
  I -- Từ chối --> J[REJECTED, đơn hủy, hoàn tiền nếu đã thu]
  H -- Quá 24 giờ --> K[TIMEOUT, đơn hủy]
```

Phần từ ô H trở xuống là code đang chạy của RSK-01, không đổi. Marketplace và payment không phải sửa gì ở khâu nhận kết quả.

Cách tổ chức code: tách phần chấm điểm thành hàm thuần `scoreOrder(order, context, config)` trả về danh sách luật chạm (thay `evaluateRules` hiện tại); `onPlaced` lo việc truy vấn `context` rồi gọi hàm. Hàm thuần nên test được đủ từng luật mà không cần database.

### 3.7. API và giao diện (`/api/approval/v1`)

Không thêm API mới, mở rộng dữ liệu trả về của API kiểm tra đơn đang có:

| API | Thêm |
| --- | --- |
| Danh sách hồ sơ kiểm tra đơn | Trường `riskScore`, `riskLevel` (`LOW`/`MEDIUM`/`HIGH`); thêm lọc theo mức; hồ sơ chờ duyệt xếp rủi ro cao lên trước, rồi tới chờ lâu nhất. |
| Chi tiết hồ sơ | `rulesHit` có điểm và lý do; `buyerStats` thêm số đơn hoàn tất, giao thất bại, trả hàng; `linkedAccounts`: các tài khoản dùng chung số điện thoại, địa chỉ hoặc thiết bị (tên, email che bớt, dùng chung cái gì, số đơn). |
| Cấu hình chính sách | Tự có thêm các dòng điểm và ngưỡng (khai báo trong `APPROVAL_SETTINGS`), sửa có phiên bản và nhật ký như hiện tại. |

Giao diện Quản trị › Kiểm tra đơn: cột "Điểm rủi ro" có nhãn màu (xám, vàng, đỏ); trang chi tiết có bảng "Luật đã chạm" (tên luật bằng tiếng Việt, điểm, lý do) và khối "Tài khoản liên kết". Việc khóa một tài khoản vẫn do admin tự làm ở Quản trị › Người dùng (đã có), hệ thống không tự khóa.

### 3.8. Cấu hình thêm vào `settings` của approval

Ngưỡng chờ duyệt (40), ngưỡng rủi ro cao (80), điểm của 8 luật điểm, và các tham số: số đơn giao thất bại (2) trong số ngày (90), số tài khoản liên kết (2) trong số ngày (30), số đơn (3) trong số phút (60), mức tiền của người mua mới (2.000.000đ), số lượng một dòng hàng (5), tỉ lệ trả hàng (30%) với số đơn tối thiểu (5).

### 3.9. Đã làm: khác bản thiết kế ở đâu

| Chỗ | Thiết kế ban đầu | Đã làm | Lý do |
| --- | --- | --- | --- |
| Cột mới ở `order_checks` | 8 cột | 9 cột: thêm `high_risk` | Lưu mức "rủi ro cao" lúc kiểm để xếp hàng chờ ổn định, không đổi theo khi admin sửa ngưỡng sau đó |
| Index | Thêm (`buyer_id`, `created_at`) | Thay luôn index `buyer_id` cũ bằng index này | Index ghép đã đủ cho truy vấn theo người mua |
| `rules_hit` | Mọi phần tử `{ rule, points, detail }` | Luật cứng giữ dạng cũ `{ rule, threshold }`, luật điểm dạng `{ rule, points, detail }` | Không đổi dữ liệu đã lưu của các đơn cũ |
| Lọc danh sách | Theo `LOW`/`MEDIUM`/`HIGH` | Lọc `highRisk=true/false` | Chỉ cần tách nhóm rủi ro cao; mức `MEDIUM`/`LOW` tính khi trả về theo ngưỡng duyệt hiện tại |
| Menu admin | "Duyệt đơn lớn" | "Duyệt đơn", tiêu đề trang "Duyệt đơn lớn và đơn rủi ro" | Hàng chờ giờ gồm cả đơn rủi ro không lớn |
| `scripts/e2e-risk.mjs` | Script chạy qua API thật | Chưa làm; 4 kịch bản (tài khoản liên kết, seller tự mua, bom hàng COD, đơn bình thường) và thêm dùng lại voucher, trả hàng nhiều nằm trong test tích hợp `services/approval-service/test/risk-scoring.e2e.spec.ts` | Cần cả 4 service đang chạy; test tích hợp chạy được trên CI |

Giới hạn đã biết: luật `SELF_DEALING` theo thiết bị chỉ phát hiện khi chủ shop từng đặt hàng trên sàn từ thiết bị đó; luật đếm theo mã thiết bị bị qua mặt nếu xóa dữ liệu trình duyệt (mục 3.5, 7).

## 4. Hai phần liên quan nhau thế nào

- Gợi ý chỉ học từ **đơn con đã hoàn tất**. Đơn bị từ chối ở bước kiểm tra thì bị hủy, không bao giờ hoàn tất, nên seller tự mua bị chặn sẽ không đẩy được hàng mình lên "Bán chạy" hay "Thường được mua cùng".
- Hai phần nằm ở hai service khác nhau, không gọi nhau, làm song song được.

## 5. Kiểm thử và demo

| Việc | Nội dung |
| --- | --- |
| Test tự động (bắt buộc) | `scoreOrder`: mỗi luật có ca chạm và ca không chạm, ca cộng nhiều luật, ca điểm 0 tắt luật, ca sự kiện bản cũ không có `risk`. Bộ đếm RSK-03: sự kiện tới lặp không cộng hai lần. Gợi ý: công thức điểm mua cùng, lọc món đã mua, giới hạn mỗi danh mục và mỗi shop, bù hàng bán chạy khi không có tín hiệu. |
| Dữ liệu demo gợi ý | `pnpm seed:demo` thêm khoảng 40 người mua và 300 đơn hoàn tất giả theo quy luật (mua iPhone thì hay mua ốp và sạc Apple…), gắn sẵn danh mục phụ kiện, rồi chạy job tính lại. |
| Kịch bản gian lận | Script `scripts/e2e-risk.mjs` đi qua API thật như `scripts/e2e.mjs`: (1) ba tài khoản đặt hàng về cùng một số điện thoại, đơn thứ ba bị giữ; (2) chủ shop dùng tài khoản phụ mua hàng shop mình, bị giữ với lý do tự mua; (3) người mua có 2 đơn COD giao thất bại (đẩy bằng bộ mô phỏng GHN), đơn COD thứ ba bị giữ; (4) đơn bình thường vẫn qua ngay. |
| Số liệu báo cáo | Kết quả REC-06 (Hit-rate@10 so với bán chạy) và bảng kết quả 4 kịch bản gian lận, ghi vào `docs/bao-cao/p7-tong-ket.md`. |

## 6. Thứ tự làm

Mỗi dòng là một nhánh và một Pull Request. Số ngày là ước lượng cho một người, chưa đo.

Cập nhật 16/11/2026: các bước gợi ý (1–4, 9 và phần REC-06 của bước 10) đã làm gộp trong nhánh `feat/REC-goi-y-san-pham`; các bước chống gian lận (5–8) gộp trong nhánh `feat/RSK-chong-gian-lan`. Còn lại: `e2e-risk.mjs` và báo cáo tổng kết P7 của bước 10.

| Bước | Nhánh | Nội dung | Ước lượng | Đụng tới |
| --- | --- | --- | --- | --- |
| 1 | `feat/REC-01-ban-chay-gan-day` | Cột `sold_recent`, bảng `product_relations`, job `rec-rebuild` (phần bán chạy) | 1 ngày | market_db |
| 2 | `feat/REC-02-san-pham-tuong-tu` | API gợi ý của trang sản phẩm, đổi hàng "Sản phẩm liên quan" | 1 ngày | marketplace, web |
| 3 | `feat/REC-03-mua-cung` | Tính mua cùng trong job, hàng ở trang sản phẩm và giỏ, dữ liệu demo | 2 ngày | marketplace, web, seed |
| 4 | `feat/REC-04-phu-kien` | Cột danh mục phụ kiện, màn admin, hàng ở trang sản phẩm | 1 ngày | market_db, web |
| 5 | `feat/RSK-02-cham-diem` | `scoreOrder`, cột `risk_score`, các luật dùng dữ liệu sẵn có (`BULK_QTY`, `VELOCITY` theo tài khoản), cấu hình | 2 ngày | approval |
| 6 | `feat/RSK-03-lich-su-nguoi-mua` | Ba cột đếm, nhận 3 sự kiện, luật `NEW_BUYER`, `COD_FAIL_HISTORY`, `HIGH_RETURN` | 2 ngày | approval |
| 7 | `feat/RSK-04-tai-khoan-lien-ket` | Khối `risk` trong `order.placed`, mã thiết bị ở web, luật `LINKED_ACCOUNTS`, `SELF_DEALING`, `VOUCHER_REUSE` | 3 ngày | **shared (báo cả nhóm)**, marketplace, approval, web |
| 8 | `feat/RSK-05-man-hinh-admin` | Điểm, nhãn, bảng luật, tài khoản liên kết | 2 ngày | approval, web |
| 9 | `feat/REC-05-goi-y-hom-nay` | API trang chủ, vừa xem, khối trang chủ | 3 ngày | marketplace, web |
| 10 | `chore/p7-nghiem-thu` | REC-06, `e2e-risk.mjs`, báo cáo tổng kết | 2 ngày | scripts, docs |

Bước 1 đến 4 và bước 5, 6 không phụ thuộc nhau, hai người làm song song được. Bước 7 là bước duy nhất đổi hợp đồng giữa hai service, nên để sau khi 5 và 6 đã chạy ổn.

## 7. Rủi ro và giới hạn cần nói rõ khi bảo vệ

- **Bắt nhầm người tốt.** Gia đình dùng chung địa chỉ, công ty đặt hàng cho nhân viên sẽ chạm `LINKED_ACCOUNTS`. Vì vậy hệ thống chỉ **giữ đơn chờ người duyệt**, không tự hủy hay tự khóa tài khoản, và địa chỉ không tự nó làm chạm luật liên kết (chỉ số điện thoại và thiết bị).
- **Mã thiết bị xóa được.** Là tín hiệu phụ, đã nói ở mục 3.5.
- **Thêm việc cho admin.** Ngưỡng 40 điểm là con số khởi điểm; sau khi chạy thử cần xem bao nhiêu đơn bị giữ rồi chỉnh.
- **Gợi ý trên dữ liệu giả.** Số liệu REC-06 chỉ chứng minh thuật toán tìm lại được quy luật đã cài vào dữ liệu demo, không chứng minh hiệu quả với người dùng thật. Ghi rõ điều này trong báo cáo.
- **Quy mô.** Job mua cùng ghép cặp trong SQL, ổn với vài chục nghìn đơn; lớn hơn thì phải tính dần theo ngày thay vì tính lại toàn bộ.
