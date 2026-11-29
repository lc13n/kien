# TASK_TEMPLATE.md

Mẫu câu lệnh giao task cho công cụ AI. Sáu phần, giữ đúng thứ tự — ràng buộc
phải đọc trước yêu cầu.

---

## Mẫu trống

```
[1] BỐI CẢNH
Dự án: sàn thương mại điện tử kiến trúc microservices.
Dịch vụ: <Marketplace (NestJS + Prisma) | Security (FastAPI) | Chatbot (FastAPI)>

[2] ĐÍNH KÈM
- CONSTRAINTS.md
- schema.prisma (phần: <tên các model liên quan>)
- <tệp mẫu cùng lớp đã viết xong>

[3] MỤC TIÊU
<Trích từ tài liệu thiết kế, nêu rõ mục số mấy>

[4] PHẠM VI
Chỉ tạo hoặc sửa các tệp sau:
- <đường dẫn tệp 1>
- <đường dẫn tệp 2>
Không sửa tệp nào khác.

[5] RÀNG BUỘC NHẮC LẠI
- <ràng buộc quan trọng nhất với task này>
- <ràng buộc thứ hai>
- <ràng buộc thứ ba>

[6] KIỂM TRA
<Một câu mô tả cách xác nhận task đã xong, phải chạy được>

---
Nếu có chỗ nào trong yêu cầu mâu thuẫn với CONSTRAINTS.md, dừng lại và hỏi
thay vì tự quyết.
Liệt kê những giả định đã đưa ra trong quá trình viết, nếu có.
```

---

## Ví dụ đã điền — hàm trừ tồn kho

```
[1] BỐI CẢNH
Dự án: sàn thương mại điện tử kiến trúc microservices.
Dịch vụ: Marketplace (NestJS + Prisma).

[2] ĐÍNH KÈM
- CONSTRAINTS.md
- schema.prisma (phần: ProductVariant, SubOrder, OutboxEvent)
- src/orders/orders.service.ts (làm mẫu phong cách)

[3] MỤC TIÊU
Viết hàm trừ tồn kho theo mục 3.4 của tài liệu thiết kế. Hàm nhận danh sách
mặt hàng, sắp xếp theo variantId tăng dần, với mỗi mặt hàng chạy một câu
UPDATE có điều kiện và kiểm tra số dòng ảnh hưởng. Trả về thành công hoặc
ném OutOfStockError kèm variantId.

[4] PHẠM VI
Chỉ tạo:
- src/orders/stock.service.ts
- src/orders/stock.service.spec.ts
Không sửa tệp nào khác.

[5] RÀNG BUỘC NHẮC LẠI
- Không thêm cột version, câu UPDATE đã nguyên tử (1.1)
- Sắp xếp variantId tăng dần trước khi lặp (1.2)
- Dùng $executeRaw, không dùng phương thức update thông thường

[6] KIỂM TRA
Viết kèm kiểm thử gửi 100 lời gọi đồng thời mua biến thể còn 10 đơn vị,
kết quả phải đúng 10 lần thành công và tồn kho về 0, không âm.

---
Nếu có chỗ nào trong yêu cầu mâu thuẫn với CONSTRAINTS.md, dừng lại và hỏi
thay vì tự quyết.
Liệt kê những giả định đã đưa ra trong quá trình viết, nếu có.
```

---

## Ví dụ đã điền — bộ chuyển tiếp hộp thư đi

```
[1] BỐI CẢNH
Dự án: sàn thương mại điện tử kiến trúc microservices.
Dịch vụ: Marketplace (NestJS + Prisma).

[2] ĐÍNH KÈM
- CONSTRAINTS.md
- schema.prisma (phần: OutboxEvent)
- src/orders/stock.service.ts (làm mẫu phong cách)

[3] MỤC TIÊU
Viết bộ chuyển tiếp hộp thư đi theo mục 3.7 của tài liệu thiết kế. Mỗi giây
nhận một lô tối đa 20 sự kiện chưa gửi bằng câu lệnh SKIP LOCKED có đặt
claimed_until, xác nhận giao dịch ngay, sau đó mới gọi POST /internal/events
của Security Service bên ngoài giao dịch. Gửi thành công thì đặt sent_at;
lỗi thì để nguyên để lô sau lấy lại.

[4] PHẠM VI
Chỉ tạo:
- src/outbox/outbox.forwarder.ts
- src/outbox/outbox.forwarder.spec.ts
Không sửa tệp nào khác.

[5] RÀNG BUỘC NHẮC LẠI
- Nhận việc và xác nhận giao dịch trước, gọi HTTP sau (1.4)
- Không giữ giao dịch mở trong lúc gọi HTTP
- Mã dịch vụ so sánh bằng hàm thời gian hằng (3.6)

[6] KIỂM TRA
Chạy hai bản sao cùng lúc với 50 sự kiện chờ, mỗi sự kiện chỉ được gửi
đúng một lần. Giả lập Security trả lỗi, sự kiện phải được lấy lại ở lô sau.

---
Nếu có chỗ nào trong yêu cầu mâu thuẫn với CONSTRAINTS.md, dừng lại và hỏi
thay vì tự quyết.
Liệt kê những giả định đã đưa ra trong quá trình viết, nếu có.
```

---

## Ví dụ đã điền — nạp mô hình bên Python

```
[1] BỐI CẢNH
Dự án: sàn thương mại điện tử kiến trúc microservices.
Dịch vụ: Security (FastAPI + scikit-learn).

[2] ĐÍNH KÈM
- CONSTRAINTS.md
- app/core/features.py (hàm trích xuất đặc trưng đã viết xong)

[3] MỤC TIÊU
Viết thành phần nạp và chạy mô hình theo mục 4.3 và 4.4 của tài liệu thiết kế.
Nạp model.pkl và scaler.pkl một lần lúc khởi động ứng dụng. Hàm predict nhận
dict đặc trưng, chuẩn hóa rồi chạy mô hình, trả về điểm bất thường đã chuẩn hóa
về thang 0 đến 1.

[4] PHẠM VI
Chỉ tạo:
- app/core/predictor.py
- tests/test_predictor.py
Không sửa tệp nào khác.

[5] RÀNG BUỘC NHẮC LẠI
- Bọc lời gọi predict qua loop.run_in_executor (5.1)
- Nạp cả scaler, không chỉ model
- Thứ tự cột đặc trưng lấy từ features.py, không tự định nghĩa lại

[6] KIỂM TRA
Điểm cuối /health/ready trả về chưa sẵn sàng khi mô hình chưa nạp xong.
Gọi predict 50 lần đồng thời, thời gian phản hồi trung vị dưới 50 mili giây
và không có yêu cầu nào bị chặn.

---
Nếu có chỗ nào trong yêu cầu mâu thuẫn với CONSTRAINTS.md, dừng lại và hỏi
thay vì tự quyết.
Liệt kê những giả định đã đưa ra trong quá trình viết, nếu có.
```

---

## Ba điều kiểm tra khi rà soát kết quả

| Kiểm tra | Cách làm |
|---|---|
| **Vi phạm ràng buộc** | Đối chiếu với các ràng buộc đã nhắc ở phần [5]; đây là chỗ hay sai nhất |
| **Ngoài phạm vi** | Xem danh sách tệp đã thay đổi, có tệp nào không nằm trong phần [4] không |
| **Không hiểu** | Có đoạn nào đọc không hiểu thì yêu cầu giải thích hoặc viết lại đơn giản hơn, đừng để đó |

---

## Khi nào nên tự viết thay vì giao

- Đoạn mã dưới 50 dòng và bạn đã biết cách viết
- Chỗ liên quan trực tiếp tới tiền: hàm ghi bút toán, hàm tính hoa hồng, hàm phân bổ giảm giá
- Chỗ đã giao ba lần mà vẫn sai
- Mọi quyết định thiết kế: chọn danh sách đặc trưng, đặt trọng số luật, chọn ngưỡng
