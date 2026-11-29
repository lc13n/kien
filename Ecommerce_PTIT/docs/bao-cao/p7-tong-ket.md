# Tổng kết P7: gợi ý sản phẩm và chống gian lận

Ngày 16/11/2026. Code trên nhánh `feat/REC-goi-y-san-pham` (gồm cả phần chống gian lận; nhánh `feat/RSK-chong-gian-lan` chỉ có phần B, giữ để xem riêng). Thiết kế, quyết định và chỗ khác bản thiết kế: `docs/phan-tich/14-p7-goi-y-va-chong-gian-lan.md` (mục 2.8 và 3.9). API: `docs/api/README.md` mục 7b, 7c. Sự kiện: `docs/api/events.md` mục 7c. Bảng: `docs/erd/README.md`.

## 1. Trạng thái

- `pnpm lint`, `typecheck`, `build`, `test` đều qua. Có **636 test**: marketplace 358, approval 93, payment 92, user 64, nest-common 29.
- Ba commit:

  | Commit | Nội dung |
  | --- | --- |
  | `e250f3c` | Gợi ý sản phẩm (REC-01..06) |
  | `18585ac` | Gợi ý: giữ kết quả công khai 1 phút; trang chủ chỉ tải gợi ý khi cuộn tới |
  | `1af10d1` | Chống gian lận (RSK-02..05) |

- Hai migration mới, không sửa migration cũ:
  - `20261116004608_p7_recommendations` (marketplace);
  - `20261116013820_p7_risk_scoring` (approval).
- Chưa push, chưa mở Pull Request.

## 2. Chức năng đã làm

### Phần A: gợi ý sản phẩm (marketplace-service, module `src/recommendations`)

| Mã | Chức năng |
| --- | --- |
| REC-01 | Bán chạy gần đây: số bán 30 ngày (`products.sold_recent`), job đêm tính lại; sắp xếp "Bán chạy" dùng số này |
| REC-02 | Sản phẩm tương tự: cùng danh mục, giá lệch tối đa 30%, gần giá trước rồi bán chạy, sao |
| REC-03 | Thường được mua cùng: bảng `product_relations` tính đêm từ đơn hoàn tất 180 ngày (cùng đơn hoặc cách nhau ≤ 14 ngày, ≥ 2 người mua) |
| REC-04 | Phụ kiện đi kèm: admin gắn danh mục phụ kiện cho danh mục (`categories.accessory_category_ids`) |
| REC-05 | Trang chủ: "Sản phẩm vừa xem" và "Gợi ý hôm nay" có lý do ("Vì bạn đã xem…", "Thường mua cùng…"); giỏ hàng có gợi ý mua kèm |
| REC-06 | Đo Hit-rate@10 bằng `pnpm --filter @san/marketplace-service eval:recommendations` |

Kết quả đo trên dữ liệu demo (Hit-rate@10: tỉ lệ lần mua tiếp theo của người mua nằm trong 10 gợi ý đầu):

| Nhóm | Hệ gợi ý | Chỉ hàng bán chạy |
| --- | --- | --- |
| Tất cả người mua | 38,8% | 34,7% |
| Mua tiếp trong 14 ngày | 88,2% | 76,5% |
| Phiên mua mới | 12,5% | 12,5% |

Dữ liệu demo là giả lập, nên đây chỉ là số minh họa cách đo, không phải hiệu quả thật.

### Phần B: chống gian lận (approval-service, `src/order-checks`)

Mỗi đơn mới được chấm điểm theo 8 luật, cộng thêm 2 luật cũ của P3.

| Luật | Bắt gì | Điểm mặc định |
| --- | --- | --- |
| Người bán tự mua | Số điện thoại, địa chỉ nhận trùng shop trong đơn, hoặc thiết bị chủ shop từng dùng | 60 |
| Từng bom hàng COD | Đơn COD, đã có ≥ 2 đơn giao thất bại trong 90 ngày | 40 |
| Dùng lại voucher sàn | Mã đã được tài khoản khác cùng số điện thoại hoặc thiết bị dùng | 40 |
| Nhiều tài khoản liên kết | Số điện thoại hoặc thiết bị đã dùng cho ≥ 2 tài khoản khác trong 30 ngày | 30 |
| Đặt dồn dập | ≥ 3 đơn trong 60 phút | 25 |
| Người mua mới, đơn lớn | Chưa có đơn hoàn tất, đơn ≥ 2.000.000đ | 20 |
| Trả hàng nhiều | Trên 30% số đơn có trả hàng, khi đã có ≥ 5 đơn | 20 |
| Mua số lượng lớn | Một món từ 5 cái | 15 |

- Từ 40 điểm thì đơn chờ admin Tài chính duyệt. Từ 80 điểm thì có nhãn "Rủi ro cao" và lên đầu hàng chờ.
- **Không bao giờ tự từ chối đơn hay khóa tài khoản**, theo lựa chọn của chủ đồ án. Không dùng địa chỉ IP.
- marketplace chỉ gửi **mã băm HMAC** của số điện thoại, địa chỉ và mã thiết bị trong `order.placed`, không gửi dữ liệu thô.
- approval tự đếm lịch sử người mua từ các sự kiện `shop_order.completed`, `shop_order.delivery_failed`, `return.resolved`, không đọc database của service khác.

## 3. Thay đổi theo phần

- **packages/shared**: `OrderPlacedPayload` thêm trường tùy chọn `risk` (kiểu `OrderRiskSignals`). Bản cũ vẫn chạy được. **Đây là thay đổi hợp đồng sự kiện: báo người phụ trách marketplace và approval.**
- **marketplace**:
  - Module `recommendations`: 4 API, job `recommendations-rebuild` lúc 3 giờ sáng, bộ nhớ giữ kết quả công khai 1 phút.
  - Checkout đọc header `X-Device-Id` và tạo mã băm (`src/checkout/risk-signals.ts`).
  - Script `seed-demo-recommendations.ts` (gọi từ `seed:demo`) tạo khoảng 230 đơn hoàn tất của 60 "Khách demo".
- **approval**:
  - Bảng `order_checks` thêm 9 cột (điểm, mã băm, bộ đếm lịch sử) và 5 index; không thêm bảng.
  - Luật chấm điểm là hàm thuần trong `risk-rules.ts`.
- **web**:
  - Trang chủ: khối gợi ý, chỉ tải khi cuộn tới. Trang sản phẩm: 3 hàng gợi ý. Giỏ hàng: gợi ý mua kèm.
  - Admin danh mục: chọn phụ kiện, nút "Tính lại gợi ý".
  - Đặt hàng gửi kèm mã thiết bị ngẫu nhiên lưu trong trình duyệt.
  - Quản trị › Duyệt đơn: điểm, bộ lọc, luật đã chạm, tài khoản liên kết.
- Không thêm thư viện nào.

## 4. Biến `.env` và cấu hình mới

- marketplace: **`RISK_HASH_SECRET`** (khóa băm). Cách tạo ghi trong `.env.example`.
  - Để trống thì dùng khóa mặc định và service ghi cảnh báo lúc khởi động.
  - Khi chạy thật hoặc trên k3s phải đặt khóa này và **không đổi nữa**: đổi khóa thì đơn cũ không so được với đơn mới.
- Bảng `settings` của marketplace: `rec_sold_days` (30), `rec_history_days` (180), `rec_gap_days` (14), `rec_price_percent` (30), `rec_min_buyers` (2).
- Bảng `settings` của approval: 20 khóa `risk_*`, gồm hai ngưỡng (40, 80), điểm từng luật và tham số từng luật. Đặt điểm 0 là tắt luật đó.
- Mọi khóa trên đều sửa ở Quản trị › Cấu hình chính sách.

## 5. Trang cần mở xem (không chạy trình duyệt tự động theo `CLAUDE.md`)

- **Người mua**:
  - Trang chủ: cuối trang có "Sản phẩm vừa xem" và "Gợi ý hôm nay"; khi kéo xuống, khung chờ hiện một chút rồi ra sản phẩm.
  - Trang sản phẩm: "Sản phẩm tương tự", "Thường được mua cùng", "Phụ kiện đi kèm", "Sản phẩm khác của shop".
  - Giỏ hàng: khối gợi ý.
- **Admin**:
  - Quản trị › Danh mục: chọn phụ kiện, nút "Tính lại gợi ý".
  - Quản trị › Duyệt đơn: danh sách và chi tiết. Mục menu đổi tên từ "Duyệt đơn lớn".

## 6. Giới hạn cần nói rõ khi bảo vệ

- **Gợi ý**:
  - Sản phẩm vừa ngừng bán có thể còn hiện trong gợi ý tối đa 1 phút.
  - Bảng "mua cùng" chỉ cập nhật mỗi đêm hoặc khi admin bấm tính lại.
  - Khách mới, chưa có tín hiệu gì, chỉ thấy hàng bán chạy.
- **Chống gian lận**:
  - Xóa dữ liệu trình duyệt là có mã thiết bị mới, nên số điện thoại nhận hàng là tín hiệu chính.
  - Luật "người bán tự mua" theo thiết bị chỉ bắt được khi chủ shop từng đặt hàng trên sàn từ chính thiết bị đó.
  - Điểm và ngưỡng là con số đặt tay, chưa học từ dữ liệu thật.
- **Dữ liệu demo**: các đơn demo của gợi ý chỉ nằm trong marketplace. payment-service không biết các đơn này, nên báo cáo tài chính không tính.

## 7. Việc bạn cần làm

1. Xem code, rồi quyết có push và mở Pull Request không. Có thể mở một PR cho cả nhánh, hoặc hai PR riêng.
2. Trong PR, báo người phụ trách marketplace và approval về trường mới `risk` của `order.placed`.
3. Sau khi kéo code: `pnpm install`, `pnpm db:migrate`, `pnpm seed:demo`, rồi `pnpm dev`.

## 8. Còn để sau

- Script `scripts/e2e-risk.mjs` chạy thử kịch bản gian lận qua cả 4 service thật. Hiện các kịch bản được kiểm bằng test tích hợp trong `services/approval-service/test/risk-scoring.e2e.spec.ts`.
- Đo tải bằng k6 để biết số người dùng chịu được. Phải hỏi trước, vì cần cài công cụ mới.
- Kubernetes (k3s, DEPLOY-01) cho buổi demo.
