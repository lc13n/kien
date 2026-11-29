# Cài lại DeepSeek Chat trên máy Windows khác

Cập nhật: 15/11/2026. Tài liệu ghi lại cấu hình thực tế và các giới hạn đã biết.
Không chứa API key. Các đường dẫn có `lc13n` hoặc `C:\kien` là của máy cũ; cần thay khi chuyển máy.

## 1. Kết quả đã thực hiện

- Dùng Electron tạo ứng dụng Windows có cửa sổ riêng, tên **DeepSeek Chat**; không mở chat bằng Edge app mode.
- App ID: `Local.DeepSeekChat.Desktop`; có single-instance lock, shortcut Desktop/Start Menu và thông tin ghim taskbar.
- Logo cuối cùng: cá voi DeepSeek màu trắng, nền trong suốt.
- Dùng Harness có sẵn trên máy để giữ cấu hình và lịch sử.
- Chỉ giữ provider `ai-key-gia-re`, model `deepseek-v4.1-flash-1017` làm mặc định.
- Tắt adapter chat DeepSeek chính thức và các adapter tìm kiếm DeepSeek chính thức. Việc đặt tiêu đề chat cũng dùng model qua proxy.
- Bổ sung tương thích OpenAI Chat Completions/DeepSeek và giới hạn đầu ra 8.192 token.

## 2. Các file cần giữ

| Thành phần | Vị trí trên máy cũ | Mục đích |
|---|---|---|
| Ứng dụng chạy được | `C:\kien\hehe\DeepSeek-Desktop\dist\win-unpacked` | Sao chép **toàn bộ thư mục**, không chỉ file exe |
| File mở ứng dụng | `dist\win-unpacked\DeepSeek Chat.exe` | Chạy Electron với cửa sổ riêng |
| Mã nguồn | `C:\kien\hehe\DeepSeek-Desktop` | Giữ `main.js`, `package.json`, `package-lock.json`, `loading.html` và các icon |
| Icon cuối cùng | `deepseek-transparent.ico` | Cá voi trắng, nền trong suốt |
| Cấu hình dùng chung | `%USERPROFILE%\.dsh\cordis.patch.yml` | Provider, model mặc định, adapter bị tắt |
| Cấu hình profile | `%USERPROFILE%\.dsh\profiles\web` | Thành phần của profile Web và plugin |
| Kho key | `%USERPROFILE%\.dsh\.credentials.yaml` | Nhập key mới; không đưa vào bản chia sẻ công khai |
| Lịch sử | `%USERPROFILE%\.dsh\sessions` | Chỉ cần nếu muốn chuyển lịch sử cũ |

Thư mục `DeepSeek-App` là launcher Edge cũ, không dùng cho bản cửa sổ riêng hiện tại.
Không dùng shortcut cũ trỏ đến launcher đó.

## 3. Chuyển ứng dụng sang máy mới

1. Đóng ứng dụng trên máy cũ trước khi sao chép.
2. Sao chép nguyên thư mục `win-unpacked` sang đường dẫn cố định trên máy mới, ví dụ `C:\Apps\DeepSeek-Chat`.
3. Kiểm tra trong thư mục mới có `DeepSeek Chat.exe`, các DLL, `locales` và `resources\app` cùng bộ `node_modules` đầy đủ. Nếu công cụ sao chép không xử lý liên kết trong `node_modules`, cần kiểm tra các liên kết không còn trỏ về máy cũ.
4. Cài Node.js tương thích. Máy cũ dùng Node **24.21.0** và Electron thuộc dòng **33.4.x**. Đây là phiên bản đã quan sát, không phải yêu cầu phải luôn dùng bản mới nhất.
5. Sửa `resources\app\main.js` trước khi mở trên máy mới như mục dưới.

### Đường dẫn Node và Harness

Launcher hiện có các dòng:

```javascript
const NODE_EXE = path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe');
const DSH_BIN = path.join(__dirname, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const DSH_HOME = path.join(os.homedir(), '.dsh');
```

Nếu Node không được cài trong thư mục đó, tìm bằng PowerShell:

```powershell
(Get-Command node.exe).Source
```

Thay `NODE_EXE` bằng đường dẫn trả về, dùng dấu `/` trong chuỗi JavaScript để tránh lỗi escape.
Ví dụ nếu Node nằm trong Program Files:

```javascript
const NODE_EXE = 'C:/Program Files/nodejs/node.exe';
```

Lệnh khởi động Harness đã đổi thành:

```javascript
spawn(NODE_EXE, [DSH_BIN, '--profile', 'web', '--no-open'], {
  env: { ...process.env, DSH_HOME },
  windowsHide: true,
  shell: false
});
```

Trong `main.js` còn danh sách log cũ ở `C:/kien/hehe/...` để tìm URL đăng nhập của server đã chạy.
Trên máy mới, xóa các đường dẫn máy cũ khỏi danh sách `candidates` hoặc sửa thành đường dẫn thực tế.
Không ghi URL đăng nhập chứa token vào tài liệu chia sẻ.

Launcher hiện tại là bản dùng cho máy cá nhân, chưa phải bộ cài độc lập đã kiểm thử trên máy Windows sạch.
Cấu hình build đang bật ASAR; cách chạy tiến trình Node với file nằm trong ASAR chưa được kiểm thử.
Để chuyển máy, ưu tiên bản `win-unpacked` hiện có với `resources/app` là thư mục thật.

## 4. Khởi tạo profile và cấu hình API

Nếu chưa có profile Web, chạy Harness lần đầu từ thư mục app, rồi đóng lại trước khi chỉnh cấu hình:

```powershell
node .\resources\app\node_modules\@deepseek-ai\dsh\lib\bin.js --profile web --no-open
```

Nếu terminal báo thiếu package hoặc DLL, bộ file đã sao chép chưa đầy đủ; không tiếp tục bằng cách xóa lịch sử hay kho key.
Profile trên máy cũ có thêm MCP REA, CraftAnything, Chrome DevTools và Playwright với đường dẫn riêng.
Không chép nguyên những đường dẫn đó sang máy mới nếu các công cụ tương ứng chưa được cài.
Với nhu cầu hỏi đáp, nên dùng profile mới trước rồi bổ sung từng plugin cần thiết.

Tạo/sửa `%USERPROFILE%\.dsh\cordis.patch.yml` bằng nội dung dưới đây.
Nếu file đã có cấu hình khác, giữ các mục cần thiết và cập nhật theo `id`, tránh tạo mục trùng.

```yaml
- id: llm-pi-ai
  config:
    providers:
      ai-key-gia-re:
        displayName: AI Key Gia Re
        api: openai-completions
        baseURL: https://chat.aikeygiare.store/api/proxy/text-chat/v1
        apiKeyEnv: AIKEYGIARE_API_KEY
        models:
          - id: deepseek-v4.1-flash-1017
            name: DeepSeek V4.1 Flash 1017
            maxTokens: 8192
        compat:
          maxTokensField: max_tokens
          supportsDeveloperRole: false
          supportsStore: false
          requiresReasoningContentOnAssistantMessages: true
        defaultMaxTokens: 8192
- id: agent-default-model
  config:
    provider: ai-key-gia-re
    model: deepseek-v4.1-flash-1017
- id: llm-deepseek
  disabled: true
- id: llm-deepseek-account
  disabled: true
- id: web-search-deepseek
  disabled: true
- id: web-deepseek-api
  disabled: true
- id: session-title-llm
  config:
    targetWords: 5
    targetCjkCharacters: 10
    maxInputBytes: 4096
    maxOutputTokens: 4096
    timeoutMs: 60000
    provider: ai-key-gia-re
    model: deepseek-v4.1-flash-1017
```

Thông tin quan trọng:

- Base URL chính xác: `https://chat.aikeygiare.store/api/proxy/text-chat/v1`.
- Adapter: `openai-completions`, tương ứng endpoint `/chat/completions`.
- Model ID chính xác: `deepseek-v4.1-flash-1017`.
- Không dùng đoạn JSON OpenCode trực tiếp làm cấu hình Harness.
- Danh sách model và key có thể thay đổi theo dịch vụ; cần kiểm tra lại khi chuyển máy sau này.
- Các mục tìm kiếm DeepSeek chính thức đang tắt, nên chức năng tìm kiếm dựa vào các adapter đó sẽ không hoạt động.

### Nhập key mới

Ưu tiên nhập trong **Settings → Models → AI Key Gia Re → Apply**.
Kho key được quản lý tại `%USERPROFILE%\.dsh\.credentials.yaml`, định dạng tối thiểu:

```yaml
version: 1
refs:
  AIKEYGIARE_API_KEY: "NHAP_KEY_MOI_TAI_DAY"
```

Nếu file đã có `records` hoặc các key khác, giữ nguyên chúng; chỉ thêm/cập nhật `refs.AIKEYGIARE_API_KEY`.
Cấu hình provider chỉ chứa tên tham chiếu `apiKeyEnv`, không chứa key thật.
Không chép key thật vào README, ảnh chụp, Git hoặc tin nhắn chia sẻ.

## 5. Logo, shortcut và taskbar

- Đặt `deepseek-transparent.ico` trong `resources\app`, cùng cấp với `main.js`.
- `main.js` phải dùng `path.join(__dirname, 'deepseek-transparent.ico')` làm icon cửa sổ và shortcut.
- App ID trong `app.setAppUserModelId`, shortcut và `window.setAppDetails` đều là `Local.DeepSeekChat.Desktop`.
- Trên máy cũ, icon tài nguyên bên trong exe cũng đã được thay bằng `rcedit --set-icon`; chỉ sửa icon cửa sổ không bảo đảm icon của file exe thay đổi.
- Mở exe một lần để ứng dụng tạo lại shortcut Desktop và Start Menu.
- Bỏ ghim Edge hoặc DeepSeek cũ, rồi nhấp phải **cửa sổ DeepSeek Chat đang chạy → Pin to taskbar**.
- Khi đổi icon mà taskbar vẫn hiện icon cũ, bỏ ghim rồi ghim lại.

## 6. Kiểm tra sau khi cấu hình

1. Mở ứng dụng và xác nhận có cửa sổ DeepSeek Chat riêng.
2. Tạo chat mới, kiểm tra model đang chọn là `AI Key Gia Re / DeepSeek V4.1 Flash 1017`.
3. Gửi `hello`, đợi câu trả lời.
4. Gửi tiếp `Hãy trả lời bằng tiếng Việt.` trong **cùng chat** để kiểm tra lịch sử nhiều lượt.
5. Nếu cần, kiểm tra gọi công cụ riêng sau khi chat cơ bản chạy được.
6. Không chỉ kiểm tra HTTP 200: phải kiểm tra phản hồi có nội dung văn bản hoặc lời gọi công cụ hợp lệ.

Máy cũ đã thử gọi API trực tiếp, streaming và hội thoại hai lượt thành công.
Chưa kiểm thử cài đặt trên máy khác; chưa xác nhận dứt điểm lỗi trong chat có toàn bộ ngữ cảnh lớn.

## 7. Lỗi EMPTY_RESPONSE và cách xử lý

Thông báo thường gặp:

```text
model "deepseek-v4.1-flash-1017" returned a completed response with no content
EMPTY_RESPONSE
```

Ý nghĩa: API/adapter báo hoàn tất nhưng Harness không nhận được nội dung hợp lệ.
Không có nghĩa chắc chắn key sai.

Log trên máy cũ ghi nhận khoảng **231.000 token đầu vào**, nhưng **0 token đầu ra**.
Một câu chat ngắn vẫn có thể đi kèm prompt hệ thống, lịch sử và mô tả nhiều công cụ/plugin.
Chưa xác định chắc thành phần nào tạo ra toàn bộ lượng token đó hoặc nguyên nhân cuối cùng phía proxy.

Các thay đổi đã thực hiện:

- Dùng `max_tokens` thay vì tự suy đoán `max_completion_tokens`.
- Tắt hỗ trợ `developer` role và `store` trong cấu hình tương thích.
- Giữ `reasoning_content` khi gửi lại lịch sử assistant.
- Hạ giới hạn đầu ra từ mặc định 128.000 xuống 8.192 token.
- Khởi động lại Harness để nạp cấu hình.
- Thử hai lượt `hello` rồi yêu cầu tiếng Việt: có văn bản trả lời ở cả hai lượt.

Nếu vẫn lỗi:

1. Thử chat mới với lời nhắn ngắn.
2. So sánh chat mới và chat cũ để phân biệt lỗi ngữ cảnh/lịch sử.
3. Kiểm tra lượng token và các plugin/công cụ được đưa vào yêu cầu; giảm thành phần không cần thiết.
4. Kiểm tra proxy có trả nội dung ở chế độ streaming và nhiều lượt không.
5. Không coi việc retry 5 lần là biện pháp sửa lỗi; cùng yêu cầu có thể tiếp tục thất bại.
6. Không dùng việc vô hiệu hóa sandbox hay phê duyệt để sửa lỗi API trống; đây là các vấn đề khác nhau.

Nếu báo `EADDRINUSE` ở cổng 3080, kiểm tra phiên Harness đang chạy. Dừng đúng phiên của ứng dụng hoặc dùng lại phiên đó; không tắt toàn bộ tiến trình Node trên máy.

## 8. DSH Purge: trạng thái đã xác minh

- Profile Web trên máy cũ có `dsh-purge-community` **1.7.14**.
- Bộ Harness đi cùng app được bộ tự kiểm tra nhận diện là **0.2.2-rc.1**.
- Có file prompt chèn và bộ tự kiểm tra báo phần này có nội dung; điều đó không tự chứng minh mọi lượt đã chèn đúng.
- Kết quả kiểm tra host: **broken**, 7/66 mục được tính là đã áp dụng, 33 mục thuộc các nhóm chờ, 4 file mục tiêu thiếu và 1 bản vá bị lệch.
- Ngoài 33 mục trong tổng hợp còn #9 và #87 chờ trong các nhóm đang lỗi.
- Chưa áp dụng nhóm bản vá mà người dùng đã nêu ở cuối trao đổi. Không xem Purge là đã hoạt động hoàn chỉnh.
- Tài liệu này không đưa quy trình vô hiệu hóa sandbox, phê duyệt hay Auto Review.

Nếu chuyển máy, kiểm tra tương thích với đúng bản Harness đang chạy; không dùng kết quả kiểm tra cũ cho một bộ cài khác.
Không cần cài Purge để dùng model qua AI Key Gia Re.

## 9. Checklist trước khi dùng trên máy mới

- [ ] Sao chép đủ app và phụ thuộc, không chỉ exe.
- [ ] Sửa đường dẫn Node và bỏ các đường dẫn máy cũ trong launcher/profile.
- [ ] Nhập key mới vào kho credentials.
- [ ] Base URL có `/v1`, model đúng ID và giới hạn đầu ra 8.192.
- [ ] Model mặc định và model đặt tiêu đề đều qua AI Key Gia Re.
- [ ] Adapter DeepSeek gốc đã tắt trong cấu hình hiệu lực.
- [ ] Test streaming và ít nhất hai lượt trong cùng chat.
- [ ] Icon trắng trong suốt và shortcut trỏ đúng exe.
- [ ] Không tuyên bố Purge đã ổn khi self-check còn lỗi.
