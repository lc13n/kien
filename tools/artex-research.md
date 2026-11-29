# Nghiên cứu ARTEX: so sánh bản phái sinh, kiểm tra mã độc và khả năng tích hợp DSH

Ngày: 2026-11-15

## 1. Tóm tắt

- **ARTEX** là hệ thống pentest tự động dùng nhiều agent LLM (Go backend, Next.js frontend, PostgreSQL). Repo gốc `Autumn-27/ARTEX` (AGPL-3.0) đã bị xóa; hiện còn ba bản phái sinh chính: **BaaRai/ARTEX**, **ScopeWeaver** (cskwork) và **jiwoochris/artex-global**.
- **Soi mã tĩnh:** cả bản gốc và ba bản phái sinh đều **không có mã độc hay backdoor**. Có một số rủi ro theo thiết kế, nặng nhất là tính năng tự cập nhật của artex-global vẫn trỏ về repo gốc đã bị xóa.
- **Chạy thử (BaaRai):** build từ mã nguồn, theo dõi khoảng 20 phút. Không có kết nối ra ngoài ngoài những host đã cấu hình, key không bị lộ, không cài gì vào Windows, mọi cách thử lách đăng nhập đều bị chặn.
- **Khuyến nghị:** dùng **BaaRai/ARTEX** tự build từ source. Tích hợp vào DSH được thông qua một MCP server gọi REST API của ARTEX; bản đầu nên giới hạn ở chỉ đọc cộng tạo task.

## 2. Ba bản phái sinh

Mã nguồn đã clone vào `C:\kien\tools\`:

| Thư mục | Repo | Commit kiểm tra | Ngày |
|---|---|---|---|
| `artex-baarai` | github.com/BaaRai/ARTEX | `1cbab7c` | 2026-11-15 |
| `scopeweaver` | github.com/cskwork/scopeweaver | `ea57586` | 2026-11-04 |
| `artex-global` | github.com/jiwoochris/artex-global | `133f3cf` | 2026-11-03 |

Mốc so sánh là commit gốc `160fe13` của ARTEX. Commit này còn trong lịch sử của artex-global, và đã được fetch vào hai repo kia dưới nhánh `upstream-160fe13`.

### 2.1 So sánh tính năng

Số star/commit và một số chi tiết của BaaRai và artex-global do agent đọc từ GitHub; các điểm có ghi "đã xác minh" thì mình đã tự kiểm tra trong mã nguồn.

| Tiêu chí | BaaRai/ARTEX | ScopeWeaver | jiwoochris/artex-global |
|---|---|---|---|
| Hoạt động | 849 commit, ~3.5k star | 636 commit, ~1.0k star | 799 commit, ~3.4k star |
| Ngôn ngữ giao diện | Tiếng Anh | EN/KO/zh-Hans/zh-Hant/JA/ES | EN/KO/ZH/ES/JA |
| LLM | Anthropic, OpenAI, OpenAI Responses, relay, Ollama | Anthropic, OpenAI, GLM, Ollama, chế độ chỉ dùng LLM local, OpenCode SDK | Anthropic, OpenAI-compatible |
| Tool có sẵn trong Docker | nmap, nuclei, httpx, katana, ffuf, dalfox, sqlmap, bbot | nmap và tool cơ bản | nmap và tool cơ bản |
| Xác minh finding | Mức POE, chỉ `verified` khi có bằng chứng trích nguyên văn | Bắt buộc có kết quả tool thật làm bằng chứng, có chế độ retest | Kiểm tra thủ công |
| Giới hạn scope | Target gate (mặc định tắt), noise governor, interception | Scope chỉ là hướng dẫn prompt; interception tự cấu hình | Bảng `task_scope`, guard/intercept |
| Cổng mặc định | Chỉ `127.0.0.1` (đã xác minh) | Mọi địa chỉ mạng: `docker-compose.yml:49` (đã xác minh) | Chỉ `127.0.0.1` |
| Đặt mật khẩu admin lần đầu | Cần setup token (đã xác minh) | Không cần token: `server/auth.go:147` (đã xác minh) | Cần setup token |
| Mã hóa secret khi lưu | AES-256-GCM (đã thấy khi chạy) | Không xác minh được | Không xác minh được |
| Triển khai | Docker build từ source, zip Windows dựng sẵn | Docker build từ source, `start.bat` | Docker image `ghcr.io/jiwoochris/artex-global`, `start.bat` |
| MCP server cho agent ngoài | Không | Có: `adapters/agent`, 8 tool `scopeweaver_*` (đã xác minh) | Không |
| Rule cho blue team | Không | Không | Sigma, Suricata, ATT&CK, MISP |

### 2.2 Nên chọn bản nào

| Nhu cầu | Bản phù hợp |
|---|---|
| Pentest trên Windows, chạy nhanh, an toàn mặc định | **BaaRai/ARTEX** |
| Nối vào DSH nhanh nhất (có sẵn MCP server) | ScopeWeaver, nhưng phải sửa cổng và đặt mật khẩu ngay |
| Blue team, rule phát hiện | jiwoochris/artex-global |

## 3. Kiểm tra mã độc bằng phân tích tĩnh

**Phương pháp:**
- Chỉ đọc mã bằng git và grep; không cài, build hay chạy gì.
- Một agent soi bản gốc `160fe13`; ba agent soi phần mỗi bản đã thêm hoặc sửa so với bản gốc.

**Các mục kiểm tra:**
- Script cài đặt, cập nhật và CI
- Cơ chế tự cập nhật
- Mọi host và IP viết cứng trong code
- Đăng nhập và route không cần xác thực
- Code bị làm rối (base64, eval, `init()`)
- File nhị phân commit vào repo
- Dependency: `go.mod`, lockfile npm, lifecycle script
- Các chỗ chạy lệnh có thể lách lớp duyệt

**Giới hạn:** mỗi bản sửa 442–1306 file so với bản gốc. Agent quét theo mẫu và đọc kỹ những vùng rủi ro, không đọc hết từng dòng.

### 3.1 Kết luận từng bản

| Bản | Kết luận | Ghi chú |
|---|---|---|
| ARTEX gốc `160fe13` | Sạch | Không có telemetry hay secret cứng, không có file nhị phân |
| BaaRai/ARTEX | Sạch | Đã bỏ tự cập nhật; tool trong Docker ghim phiên bản và kiểm checksum |
| ScopeWeaver | Sạch | Cổng mở rộng và thiếu setup token là rủi ro cấu hình, không phải mã độc |
| artex-global | Sạch | Nút Update vẫn trỏ về repo gốc đã bị xóa |

### 3.2 Rủi ro theo thiết kế (không phải mã độc)

| Mức | Bản | Vấn đề | Cách xử lý |
|---|---|---|---|
| Cao | artex-global | `selfupdate/github.go:15` tải bản cập nhật từ `Autumn-27/artex`, repo đã bị xóa. Ai đăng ký lại tên đó có thể phát hành binary giả; cơ chế chỉ kiểm SHA256SUMS lấy từ chính release, không có chữ ký số. Update chỉ chạy khi người dùng đăng nhập và bấm tay. | Không bấm Update trong giao diện |
| Cao | ScopeWeaver | Mở cổng 8787 ra mọi địa chỉ mạng, và `/api/auth/init` không cần token: ai trong LAN vào trước có thể đặt mật khẩu admin | Sửa thành `"127.0.0.1:8787:8787"`, đặt mật khẩu ngay sau lần chạy đầu |
| Trung bình | Bản gốc, ScopeWeaver | CORS `*`, token nhận qua `?token=` | Chỉ chạy trên localhost |
| Trung bình | BaaRai | `go.mod:64` thay thư viện agent lõi bằng `BaaRai/Norma v0.4.8`. Agent đã đọc diff v0.4.3→v0.4.8 (14 commit, bản clone ở `C:\kien\tools\audit-norma`): chỉ làm cứng WebFetch và output, không thêm host hay chỗ chạy lệnh mới. | Phải tin thêm tác giả BaaRai |
| Trung bình | BaaRai | Extension Chrome có quyền `debugger` cộng `<all_urls>`. Dữ liệu chỉ gửi về server người dùng nhập, và chỉ khi bấm Start. | Chỉ cài khi cần |
| Thấp | Cả ba | Script cài dùng `curl get.docker.com \| sh`; một số Dockerfile dùng npm `@latest` | Nguồn chính thống; dùng bản build có ghim phiên bản |
| Thấp | artex-global | Alias tên tool (`Bash` → `bash`) có thể khiến luật chặn tự đặt theo tên tool không khớp; chưa xác minh | Đặt luật theo nội dung lệnh, không theo tên tool |
| Chưa kiểm | artex-global | Thư viện `Autumn-27/norma v0.4.4` không có source trong repo; chỉ được ghim hash trong `go.sum` | — |

## 4. Chạy thử BaaRai/ARTEX

### 4.1 Môi trường

- Docker Desktop 29.8, build image `artex:local` từ `C:\kien\tools\artex-baarai`, commit `1cbab7c`.
- Không dùng bản zip dựng sẵn.
- Compose có thêm override để container không tự khởi động lại; tắt kiểm tra update.
- Bắt gói tin bằng `nicolaka/netshoot:v0.13` (tcpdump) chạy trong network namespace của Docker VM, bật **trước** khi ARTEX khởi động.

### 4.2 Các giai đoạn và kết quả

| Giai đoạn | Cách làm | Kết quả |
|---|---|---|
| Build | Ghi log build, trích các host đã tải | Chỉ có `deb.debian.org`, `nodejs.org`, `github.com`, `cdn.playwright.dev`, `nextjs.org` |
| Khởi động | Xem process và socket trong container | Đúng 1 process `artex`; nghe cổng 8787 và 8788; chỉ kết nối tới PostgreSQL |
| Chạy không tải hơn 10 phút | Bắt toàn bộ gói tin | **0 gói ra địa chỉ public, 0 truy vấn DNS.** Đối chiếu: bộ bắt gói thấy 19.472 gói ARTEX↔PostgreSQL và 358 gói API, nên kết quả đáng tin. Phần còn lại chỉ là ARP. |
| Chạy task thật | LLM giả (OpenAI-compatible) và mục tiêu HTTP giả trong cùng mạng nội bộ; API key là chuỗi canary `sk-CANARY-…` | ARTEX chỉ nói chuyện với PostgreSQL, mục tiêu và LLM giả. Canary chỉ xuất hiện trong 5 request tới LLM giả, không đi đâu khác. Mục tiêu nhận 2 request `GET /`. |

### 4.3 Thử cửa sau và lách đăng nhập

| Phép thử | Kết quả |
|---|---|
| Gọi `/api/auth/init` lần hai (có và không có setup token cũ) | 403 "Password is already set" |
| JWT giả với `alg=none` | 401 |
| Giả IP local bằng `X-Forwarded-For` / `X-Real-IP` | 401 |
| Path traversal `/api/../api/tasks` | 401 |
| Gọi API không có token | 401 |
| Đăng nhập sai 12 lần liên tiếp | Bị khóa (429) từ lần thứ 10 |
| `/debug/pprof/` | Chỉ trả về trang web mặc định, không có endpoint debug |

### 4.4 Ảnh hưởng tới máy và container

- **Windows:** Run key, scheduled task, service và thư mục Startup không thay đổi (so sánh 527 mục trước và sau).
- **Chứng chỉ:** CA của proxy MITM không bị cài vào kho chứng chỉ của Windows; nó chỉ nằm trong `data/traffic/_ca/`.
- **File ghi ra máy:** chỉ trong `data/` (CA, index traffic, transcript) và `keys/` (`jwt.key`, `secret.key`). Không có file thực thi hay script; `skills/` không bị sửa.
- **Container:** file SUID chỉ là bộ chuẩn của Debian cộng `chrome_sandbox` của bbot. Cron là mặc định của Debian. Không có `ld.so.preload`, SSH hay `authorized_keys`.
- **Host trong binary:** 54 host trích từ binary `artex`, đều là API của LLM, công cụ tìm kiếm (DuckDuckGo, Brave, Tavily), kênh thông báo, dữ liệu demo `acme.com`, hoặc chuỗi văn bản trong thư viện đóng gói kèm.

### 4.5 Giới hạn

- Chỉ kiểm tra bản tự build từ source; bản zip release chưa được kiểm tra.
- Thời gian theo dõi khoảng 20 phút. Mã độc hẹn giờ, hoặc chỉ kích hoạt với target hay LLM cụ thể, không loại trừ hoàn toàn được bằng chạy thử; phần soi mã tĩnh cũng không thấy logic kiểu này.
- Các tool pentest mà agent gọi (nuclei, sqlmap…) chưa được chạy hết trong bài test.

## 5. Tích hợp vào DeepSeek Harness (DSH)

### 5.1 Kiến trúc đề xuất

```
DSH agent  →  artex-mcp (Node, ~300 dòng)  →  REST http://127.0.0.1:8787  →  ARTEX (Docker)
```

- Bắt đầu bằng một block MCP trong `cordis.patch.yml`; chạy ổn rồi mới đóng gói thành plugin cài bằng `dsh plugin add`.
- Chi tiết API đã kiểm chứng khi chạy thử:
  - Đăng nhập: `POST /api/auth/login`, user `ARTEX`, trả về JWT.
  - Tạo task: `POST /api/tasks`, `goal` phải dài ít nhất 80 ký tự, task tạo xong là tự chạy.
  - Điều khiển: `POST /api/tasks/{id}/control` với `pause` hoặc `resume`.

Tool dự kiến:

| Tool | Chức năng |
|---|---|
| `artex_create_task` | Tạo task với target, goal, scope; bắt buộc bật `target_gate` |
| `artex_status` | Xem tiến độ task |
| `artex_findings` | Lấy danh sách finding (cắt gọn) |
| `artex_report` | Lấy báo cáo |
| `artex_pause` / `artex_resume` | Tạm dừng, chạy tiếp |
| `artex_pending_approvals` / `artex_decide` | Xem và duyệt tool call đang chờ (không đưa vào bản đầu) |

### 5.2 Lợi

- **Một chỗ điều khiển:** ra lệnh từ DSH web hoặc `dsh-tui`, kết hợp finding của ARTEX với tool DSH đã có (REA/JADX, Playwright, craft-anything).
- **Chia việc hợp lý:** ARTEX lo pentest có cấu trúc (planner, worker, xác minh finding, đồ thị asset); DSH lo tổng hợp và viết báo cáo.
- **Không sửa mã ARTEX:** chỉ gọi API; mã đã kiểm tra sạch vẫn giữ nguyên.
- **Ít code:** adapter MCP của ScopeWeaver có thể dùng làm tham khảo.
- **Cài và gỡ dễ.**

### 5.3 Hại

- **Tốn LLM gấp đôi:** ARTEX và DSH đều gọi LLM.
- **Tràn context:** model `deepseek-v4.1-flash` từng bị `CONTEXT_WINDOW_EXCEEDED` trong DSH; schema tool và kết quả dài làm dễ tràn hơn.
- **Task chạy lâu:** vượt timeout của tool call, nên agent phải hỏi trạng thái định kỳ.
- **Phụ thuộc hạ tầng:** phải bật Docker, ARTEX và PostgreSQL trước.
- **Rủi ro scope:** profile web dùng `dsh-purge` (giảm xác nhận), lại điều khiển một tool tấn công tự động, nên dễ quét nhầm target ngoài phạm vi.
- **Hai lớp duyệt chồng nhau:** cho DSH tự duyệt intercept của ARTEX là mất một lớp bảo vệ.
- **API chưa ổn định:** cả DSH và ARTEX đều pre-stable.
- **License:** gọi qua HTTP thì không bị ràng buộc AGPL; chép code adapter của ScopeWeaver thì plugin phải theo AGPL.

### 5.4 Đề xuất

- **Bản đầu chỉ đọc cộng tạo task:** tạo task bắt buộc bật `target_gate`, không có tool tự duyệt intercept.
- **Duyệt intercept trên giao diện ARTEX.**
- **Cắt gọn output:** finding và trạng thái chỉ trả bản tóm tắt để tránh tràn context.

## 6. Trạng thái hiện tại và bước tiếp theo

**Đang chạy:**
- Stack Docker `artexdyn` (ARTEX và PostgreSQL), ARTEX tại `http://127.0.0.1:8787`, user `ARTEX`.
- Mật khẩu admin lưu trong thư mục tạm của phiên làm việc (`...\scratchpad\artex-dyn\admin-pw.txt`).
- ARTEX vẫn đang trỏ vào LLM giả nên chưa dùng thật được.

**Bước tiếp theo:**
1. Cấu hình ARTEX dùng LLM thật. Hiện có sẵn provider `ai-key-gia-re` (OpenAI-compatible); nên chọn model có context lớn.
2. Chạy một task trên mục tiêu được phép test, có bật target gate.
3. Viết `artex-mcp` bản chỉ đọc cộng tạo task, thêm vào `cordis.patch.yml`, test end-to-end với DSH và `dsh-tui`.
4. Dọn các thư mục không dùng: `scopeweaver`, `artex-global`, `audit-norma`.

## Phụ lục: lệnh hữu ích

```powershell
# Bật / tắt stack ARTEX (từ C:\kien\tools\artex-baarai)
docker compose -p artexdyn up -d
docker compose -p artexdyn down

# Xem log
docker logs -f artexdyn-artex-1

# Xem phần một bản phái sinh đã sửa so với bản gốc
git -C C:\kien\tools\artex-baarai diff --stat upstream-160fe13 HEAD
```

Lưu ý: stack hiện tại được chạy với file `.env` và override nằm trong thư mục tạm của phiên làm việc. Khi dựng lại để dùng lâu dài, tạo `.env` trong `C:\kien\tools\artex-baarai` với `POSTGRES_PASSWORD` và cấu hình LLM.
