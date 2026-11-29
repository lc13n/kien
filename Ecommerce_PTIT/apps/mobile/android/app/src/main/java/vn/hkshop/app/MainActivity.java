package vn.hkshop.app;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Nút Back của Android: lùi trang trong web (giống trình duyệt); hết trang để lùi mới thoát app
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        // WebView chỉ ghi cookie xuống đĩa theo chu kỳ: ghi ngay khi app vào nền, để vuốt tắt app
        // ngay sau khi đăng nhập vẫn giữ cookie làm mới phiên (không bị đăng xuất khi mở lại)
        CookieManager.getInstance().flush();
    }
}
