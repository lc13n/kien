package local.dsh.mobile;

import android.app.*;
import android.os.Bundle;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

public final class ChatActivity extends Activity {
    private SharedPreferences preferences;
    private JSONArray history;
    private LinearLayout messages;
    private ScrollView scroll;
    private EditText input;
    private Button send;
    private Button reset;
    private TextView status;
    private String apiKey = "";
    private boolean busy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        preferences = getSharedPreferences("chat", MODE_PRIVATE);
        try {
            history = new JSONArray(preferences.getString("history", "[]"));
        } catch (JSONException invalidHistory) {
            history = new JSONArray();
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(248, 250, 255));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(dp(12) + insets.getSystemWindowInsetLeft(),
                insets.getSystemWindowInsetTop(), dp(12) + insets.getSystemWindowInsetRight(),
                insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });

        LinearLayout header = new LinearLayout(this);
        TextView title = new TextView(this);
        title.setText("DSH Mobile Chat");
        title.setTextSize(19);
        title.setTypeface(null, Typeface.BOLD);
        header.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        reset = button("Mới", () -> new AlertDialog.Builder(this)
            .setMessage("Xóa cuộc trò chuyện hiện tại?")
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Xóa", (dialog, which) -> {
                history = new JSONArray();
                save();
                messages.removeAllViews();
                status.setText("");
            }).show());
        header.addView(reset);
        header.addView(button("Khóa API", this::askForKey));
        root.addView(header);
        root.addView(button("Tùy chọn Purge", this::showChatOptions));

        scroll = new ScrollView(this);
        messages = new LinearLayout(this);
        messages.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(messages);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        for (int index = 0; index < history.length(); index++) {
            JSONObject message = history.optJSONObject(index);
            if (message != null) display(message);
        }

        status = new TextView(this);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);
        LinearLayout composer = new LinearLayout(this);
        input = new EditText(this);
        input.setHint("Nhập tin nhắn");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        input.setMaxLines(5);
        composer.addView(input, new LinearLayout.LayoutParams(0, -2, 1));
        send = button("Gửi", this::sendMessage);
        composer.addView(send);
        root.addView(composer);
        setContentView(root);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private Button button(String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    private void askForKey() {
        EditText field = new EditText(this);
        field.setHint("Khóa DeepSeek API");
        field.setSingleLine();
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        new AlertDialog.Builder(this)
            .setTitle("Khóa DeepSeek API")
            .setMessage("Khóa được giữ trong bộ nhớ khi app đang chạy.")
            .setView(field)
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Dùng khóa", (dialog, which) -> {
                apiKey = field.getText().toString().trim();
                status.setText(apiKey.isEmpty() ? "Chưa có khóa API." : "");
            }).show();
    }

    private void sendMessage() {
        String content = input.getText().toString().trim();
        if (busy || content.isEmpty()) return;
        if (apiKey.isEmpty()) {
            askForKey();
            return;
        }
        JSONObject userMessage = message("user", content);
        final String body;
        try {
            JSONArray requestMessages = new JSONArray();
            String instruction = preferences.getString("instruction", "");
            if (preferences.getBoolean("useInstruction", false) && !instruction.isEmpty()) {
                requestMessages.put(message("system", instruction));
            }
            for (int index = 0; index < history.length(); index++) {
                requestMessages.put(history.getJSONObject(index));
            }
            requestMessages.put(userMessage);
            body = new JSONObject()
                .put("model", "deepseek-flash")
                .put("thinking", new JSONObject().put("type", "disabled"))
                .put("messages", requestMessages).toString();
        } catch (JSONException invalidRequest) {
            status.setText("Không thể tạo yêu cầu.");
            return;
        }
        String key = apiKey;
        boolean retry = preferences.getBoolean("retryTemporaryFailure", false);
        busy = true;
        send.setEnabled(false);
        reset.setEnabled(false);
        input.setEnabled(false);
        status.setText("Đang chờ DeepSeek…");
        new Thread(() -> {
            try {
                String answer = completeWithRetry(body, key, retry);
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    JSONObject reply = message("assistant", answer);
                    history.put(userMessage);
                    history.put(reply);
                    save();
                    display(userMessage);
                    display(reply);
                    input.setText("");
                    finishRequest("");
                });
            } catch (Exception error) {
                String detail = error instanceof ApiFailure ? error.getMessage()
                    : "Không nhận được phản hồi hợp lệ. Kiểm tra mạng rồi thử lại.";
                runOnUiThread(() -> {
                    if (!isDestroyed()) finishRequest(detail);
                });
            }
        }, "deepseek-api").start();
    }

    private void showChatOptions() {
        LinearLayout settings = new LinearLayout(this);
        settings.setOrientation(LinearLayout.VERTICAL);
        settings.setPadding(dp(20), 0, dp(20), 0);

        CheckBox useInstruction = new CheckBox(this);
        useInstruction.setText("Dùng chỉ dẫn tùy chỉnh");
        useInstruction.setChecked(preferences.getBoolean("useInstruction", false));
        settings.addView(useInstruction);

        EditText instruction = new EditText(this);
        instruction.setHint("Ví dụ: Trả lời ngắn gọn bằng tiếng Việt");
        instruction.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        instruction.setMaxLines(5);
        instruction.setText(preferences.getString("instruction", ""));
        instruction.setEnabled(useInstruction.isChecked());
        useInstruction.setOnCheckedChangeListener((button, checked) -> instruction.setEnabled(checked));
        settings.addView(instruction);

        CheckBox retry = new CheckBox(this);
        retry.setText("Thử lại một lần khi API quá tải");
        retry.setChecked(preferences.getBoolean("retryTemporaryFailure", false));
        settings.addView(retry);

        new AlertDialog.Builder(this)
            .setTitle("Tùy chọn Purge")
            .setView(settings)
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Lưu", (dialog, which) -> preferences.edit()
                .putBoolean("useInstruction", useInstruction.isChecked())
                .putString("instruction", instruction.getText().toString().trim())
                .putBoolean("retryTemporaryFailure", retry.isChecked())
                .apply())
            .show();
    }

    private void finishRequest(String detail) {
        busy = false;
        input.setEnabled(true);
        send.setEnabled(true);
        reset.setEnabled(true);
        status.setText(detail);
    }

    private void save() {
        preferences.edit().putString("history", history.toString()).apply();
    }

    private static JSONObject message(String role, String text) {
        try {
            return new JSONObject().put("role", role).put("content", text);
        } catch (JSONException invalidMessage) {
            throw new IllegalStateException(invalidMessage);
        }
    }

    private void display(JSONObject message) {
        boolean user = "user".equals(message.optString("role"));
        TextView bubble = new TextView(this);
        bubble.setText((user ? "Bạn" : "DeepSeek") + "\n" + message.optString("content"));
        bubble.setTextSize(16);
        bubble.setTextColor(Color.rgb(20, 34, 56));
        bubble.setTextIsSelectable(true);
        bubble.setBackgroundColor(user ? Color.rgb(225, 236, 255) : Color.WHITE);
        bubble.setPadding(dp(13), dp(10), dp(13), dp(10));
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.bottomMargin = dp(8);
        messages.addView(bubble, layout);
        scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
    }

    private static String completeWithRetry(String body, String key, boolean retry) throws Exception {
        try {
            return complete(body, key);
        } catch (ApiFailure failure) {
            if (!retry || !failure.retryable) throw failure;
            Thread.sleep(2_000);
            return complete(body, key);
        }
    }

    private static String complete(String body, String key) throws Exception {
        URL url = new URL("https://api.deepseek.com/chat/completions");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(120_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Authorization", "Bearer " + key);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) {
                if (code == 401) throw new ApiFailure("Khóa API không hợp lệ.");
                if (code == 402) throw new ApiFailure("Tài khoản API không đủ số dư.");
                if (code == 429) throw new ApiFailure("API đang giới hạn yêu cầu. Hãy thử lại.");
                if (code == 503) {
                    throw new ApiFailure("API đang quá tải. Hãy thử lại sau.",
                        connection.getHeaderField("Retry-After") == null);
                }
                throw new ApiFailure("DeepSeek API trả mã HTTP " + code + ".");
            }
            StringBuilder response = new StringBuilder();
            try (Reader reader = new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8)) {
                char[] buffer = new char[4096];
                int size;
                while ((size = reader.read(buffer)) != -1) response.append(buffer, 0, size);
            }
            JSONObject reply = new JSONObject(response.toString()).getJSONArray("choices")
                .getJSONObject(0).getJSONObject("message");
            String content = reply.isNull("content") ? "" : reply.getString("content");
            if (content.trim().isEmpty()) throw new ApiFailure("DeepSeek trả về câu trả lời trống.");
            return content;
        } finally {
            connection.disconnect();
        }
    }

    private static final class ApiFailure extends IOException {
        final boolean retryable;

        ApiFailure(String message) {
            this(message, false);
        }

        ApiFailure(String message, boolean retryable) {
            super(message);
            this.retryable = retryable;
        }
    }
}
