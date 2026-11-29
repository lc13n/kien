# dsh-tui

Giao diện terminal (TUI) kiểu Grok CLI cho **DeepSeek Harness (DSH)**.

TUI tự khởi động `dsh --profile acp` rồi nói chuyện với nó qua stdio (giao thức ACP), nên không cần mở `dsh web` hay trình duyệt.

## Yêu cầu

- Node.js 20 trở lên
- Đã chạy DSH ít nhất một lần (`npx @deepseek-ai/dsh web`) để có DSH trong npm cache
- Đã cấu hình provider và API key cho DSH (`~/.dsh/cordis.patch.yml`, `~/.dsh/.credentials.yaml`)

## Cài đặt

```powershell
cd C:\kien\hehe\dsh-tui
npm install
```

Muốn gõ `dsh-tui` ở bất kỳ đâu:

```powershell
npm link
```

## Chạy

Mở **Windows Terminal** (hoặc PowerShell), rồi gõ:

```powershell
C:\kien\hehe\dsh-tui\dsh-tui.cmd
```

Chờ khoảng 5–10 giây. Khi thấy dòng `New session …` và ô `❯ Ask anything` thì gõ câu hỏi, Enter.

Agent làm việc trong **thư mục hiện tại**. Muốn dùng một workspace cụ thể thì `cd` vào đó trước:

```powershell
cd C:\Users\lc13n\Documents\deepseek-harness\default-workspace
C:\kien\hehe\dsh-tui\dsh-tui.cmd
```

### Tùy chọn dòng lệnh

| Tùy chọn | Ý nghĩa |
|---|---|
| `"câu hỏi"` | Gửi luôn prompt này khi mở |
| `-r, --resume <id>` | Mở lại một session đã lưu |
| `-C, --cwd <dir>` | Thư mục làm việc (mặc định là thư mục hiện tại) |
| `--provider <id>` `-m, --model <id>` | Chọn provider và model (mặc định lấy `agent-default-model` trong `~/.dsh/cordis.patch.yml`) |
| `--yolo` | Tự duyệt mọi tool call, không hỏi |
| `-h, --help` | Xem trợ giúp |

Biến môi trường `DSH_BIN`: đường dẫn tới `@deepseek-ai/dsh/lib/bin.js`, nếu không muốn TUI tự tìm trong npm cache.

## Phím tắt và lệnh trong TUI

| Lệnh / phím | Tác dụng |
|---|---|
| `/help` | Xem các lệnh |
| `/new` | Mở session mới |
| `/sessions` | Chọn session cũ để mở lại |
| `/resume <id>` | Mở lại session theo id |
| `/model` | Đổi model |
| `/yolo` | Bật/tắt tự duyệt tool call |
| `/clear` | Xóa màn hình |
| `/exit` | Thoát |
| `Esc` | Dừng lượt đang chạy |
| `↑` / `↓` | Lịch sử nhập |
| `Ctrl+C` ×2 | Thoát, in lệnh để resume lần sau |

Khi tool cần quyền, TUI hiện hộp chọn: dùng `↑`/`↓` hoặc phím số, `Enter` để xác nhận, `Esc` để từ chối.

## Giao diện

```
⏺ pwsh(echo hello-tui)
  ⎿  hello-tui

⏺ Output of echo hello-tui: …
    * Apple
    * Banana

╭──────────────────────────────╮
│ ❯ Ask anything, or /help     │
╰──────────────────────────────╯
 ⏺ DeepSeek V4.1 Flash 1017 · ctx 6.5k/1M (1%) · b1a78ed3
```

## Log

Stderr của DSH được ghi vào `%TEMP%\dsh-tui.log`. Xem file này khi TUI báo lỗi hoặc bị treo.

## Hạn chế

- **Không stream từng token:** ACP chỉ gửi câu trả lời khi đã viết xong.
- **Chưa có MCP:** các server của profile web (REA, Playwright, Chrome DevTools, craft-anything) chưa được nối vào.
- **Thiếu so với bản web:** không có skill redteam của dsh-purge, không hiện plan hay subagent.
- **Session không có tiêu đề:** hiện "(untitled)" vì ACP không trả tiêu đề.
- **Chưa thử:** gõ tiếng Việt có dấu trong Windows Terminal.

## Cấu trúc

```
dsh-tui/
├── bin/dsh-tui.mjs   # entry, đọc tham số dòng lệnh
├── src/agent.mjs     # khởi động DSH profile acp, kết nối ACP
├── src/app.mjs       # giao diện Ink (React)
├── src/markdown.mjs  # render markdown ra terminal
└── dsh-tui.cmd       # lệnh chạy nhanh trên Windows
```
