# CONSTRAINTS.md

> Tệp này đính kèm vào **mọi** lần giao task cho công cụ AI.
> Các ràng buộc dưới đây rút từ tài liệu thiết kế công nghệ v3, tập trung vào
> những chỗ thiết kế **cố tình khác** với mẫu phổ biến. Công cụ AI sẽ tự sửa
> về mẫu quen thuộc nếu không được nhắc.
>
> Số trong ngoặc là mục tương ứng trong tài liệu thiết kế.

---

## 1. Dữ liệu và giao dịch

**1.1.** Không thêm cột `version` cho tồn kho. Câu lệnh `UPDATE` có điều kiện đã
nguyên tử. *(3.4)*

**1.2.** Trừ tồn kho phải sắp xếp theo `variantId` tăng dần trước khi lặp, để
tránh khóa chết. *(3.4)*

```sql
UPDATE product_variants
SET stock = stock - $2
WHERE id = $1 AND stock >= $2
-- rowcount == 0 → hết hàng, ném lỗi để hủy giao dịch
```

**1.3.** Mọi chuyển trạng thái là `UPDATE` có điều kiện trên trạng thái hiện tại,
luôn kiểm tra số dòng ảnh hưởng. **Không** `SELECT` ra kiểm tra rồi mới `UPDATE`.

**1.4.** Không gọi HTTP hoặc dịch vụ ngoài bên trong giao dịch cơ sở dữ liệu.
Ghi vào bảng `outbox_events` trong cùng giao dịch, bộ chuyển tiếp gửi sau. *(3.4, 3.7)*

**1.5.** Không ghi bút toán ví lúc đặt hàng. Chỉ ghi khi `payment_state` chuyển
sang `HELD`. *(3.4, 3.10, 3.11)*

**1.6.** Sổ cái chỉ thêm, không sửa không xóa. Hoàn tiền là bút toán đảo.
Mọi bảng sổ cái có `UNIQUE (sub_order_id, type)`.

---

## 2. Tiền

**2.1.** Tiền trong cơ sở dữ liệu dùng kiểu số nguyên đồng. Trong giao diện lập
trình truyền **dạng chuỗi**, không phải số. *(7.5)*

**2.2.** Chỉ Marketplace Service tính hoa hồng, phí và số tiền giải ngân.
Nơi khác chỉ đọc giá trị đã lưu. *(7.5)*

**2.3.** Làm tròn **một lần duy nhất** theo chế độ `ROUND_HALF_UP`. Số tiền người
bán tính bằng phép trừ, không làm tròn độc lập.

```
cơ_sở     = giá_trị_đơn_con − giảm_giá   (mã của gian hàng)
hoa_hồng  = làm_tròn(cơ_sở × tỉ_lệ_hoa_hồng)
phí       = làm_tròn(cơ_sở × tỉ_lệ_phí)
người_bán = cơ_sở − hoa_hồng − phí        ← phép trừ, không làm tròn
```

**2.4.** Phân bổ mức giảm xuống đơn con bằng phương pháp **phần dư lớn nhất**,
phá hòa theo định danh nhỏ nhất. Tổng phân bổ phải bằng đúng mức giảm. *(3.12)*

**2.5.** Tỉ lệ hoa hồng và phí chốt vào đơn con **lúc đặt hàng**, không đọc lại
từ cấu hình khi giải ngân. *(3.4)*

---

## 3. Xác thực và bảo mật

**3.1.** Mã truy cập ký bằng **RS256**, không dùng HS256. Marketplace giữ khóa
riêng, Security và Chatbot chỉ giữ khóa công khai. *(7.3)*

**3.2.** Trường `sub` trong mã truy cập là **chuỗi**, không phải số nguyên.

**3.3.** Khi xác thực luôn chỉ định rõ danh sách thuật toán chấp nhận:

```python
jwt.decode(token, public_key, algorithms=["RS256"])
```

**3.4.** Vai trò và định danh lấy từ mã truy cập, **không** lấy từ tham số do phía
gọi gửi lên. Kiểm tra quyền ở tầng phụ thuộc hoặc bộ bảo vệ, không viết rải rác
trong thân hàm.

**3.5.** Chatbot chuyển tiếp mã truy cập của người dùng khi gọi Marketplace,
**không** có mã dịch vụ riêng. *(7.7)*

**3.6.** So sánh mã dịch vụ bằng hàm thời gian hằng: `timingSafeEqual` bên Node,
`hmac.compare_digest` bên Python. *(7.7)*

---

## 4. Quy ước đặt tên và định dạng

**4.1.** Lớp DTO của tầng giao diện lập trình khai báo trường theo **kiểu gạch dưới**.
Mã nghiệp vụ và Prisma Client dùng kiểu chữ lạc đà với `@map`.
Không thêm lớp chuyển đổi hay `@Expose` từng trường. *(7.2)*

```
API:     { "sub_order_id": 1, "risk_score": 75 }
DTO:     sub_order_id: number;  risk_score: number
Prisma:  subOrderId Int @map("sub_order_id")
```

**4.2.** Thời gian trao đổi dùng chuỗi ISO 8601 kết thúc bằng `Z`.

**4.3.** Lỗi trả về theo cấu trúc thống nhất, mã lỗi lấy từ tệp mã lỗi dùng chung:

```json
{ "error": { "code": "OUT_OF_STOCK", "message": "...", "details": {} } }
```

---

## 5. Riêng cho dịch vụ Python

**5.1.** Mọi lời gọi thư viện học máy và nhúng văn bản phải bọc qua
`loop.run_in_executor`, không gọi trực tiếp trong hàm `async`. *(4.3)*

```python
loop = asyncio.get_running_loop()
score = await loop.run_in_executor(None, model.predict, X)
```

**5.2.** Không dùng Alembic tạo bảng. Lược đồ do Prisma quản lý.
Model SQLAlchemy chỉ khai báo để đọc ghi. *(7.1)*

**5.3.** Mô hình E5 cần tiền tố `"query: "` cho câu hỏi và `"passage: "` cho đoạn
văn bản trước khi nhúng. *(5.1)*

**5.4.** Nội dung truy xuất từ cơ sở dữ liệu véc-tơ phải bọc trong thẻ phân tách,
câu lệnh hệ thống nói rõ đó là **dữ liệu tham khảo**, không phải chỉ dẫn. *(5.5)*

**5.5.** Một hàm trích xuất đặc trưng **duy nhất**, dùng chung cho cả huấn luyện
và vận hành. *(4.4)*

---

## 6. Không được làm

**6.1.** Không tự thêm model, bảng hoặc cột. Nếu thấy thiếu, **dừng lại và báo**,
không tự quyết.

**6.2.** Không cài thêm thư viện ngoài danh sách trong tài liệu thiết kế.
Nếu thấy cần, dừng lại và báo.

**6.3.** Không sửa tệp ngoài danh sách được giao trong task.

**6.4.** Không dùng bộ lập lịch chạy trong tiến trình ứng dụng cho các tác vụ
động đến tiền. Dùng CronJob của nền tảng điều phối. *(8.3)*

---

## 7. Hai câu thêm vào cuối mọi task

> Nếu có chỗ nào trong yêu cầu mâu thuẫn với tệp ràng buộc này, dừng lại và hỏi
> thay vì tự quyết.
>
> Liệt kê những giả định đã đưa ra trong quá trình viết, nếu có.

---

## 8. Nhật ký bổ sung

Mỗi lần công cụ vi phạm một ràng buộc chưa có trong tệp, thêm dòng vào đây.

| Ngày | Ràng buộc mới | Task phát hiện |
|------|---------------|----------------|
|      |               |                |
