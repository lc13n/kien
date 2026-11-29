-- Phân quyền trên cơ sở dữ liệu dùng chung (thiết kế 6.3), có kiểm soát phiên bản.
-- Bọc trong kiểm tra tồn tại role để lệnh di trú vẫn chạy được ở môi trường chưa tạo role.
-- Lưu ý: bảng tạo ở các lần di trú sau phải cấp quyền lại trong chính tệp di trú đó.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'marketplace_app') THEN
    GRANT USAGE ON SCHEMA public TO marketplace_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO marketplace_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO marketplace_app;
    -- Sổ cái, sổ khuyến mãi và nhật ký quản trị chỉ thêm (CONSTRAINTS 1.6, đặc tả 2.4.e, 7.9).
    REVOKE UPDATE, DELETE ON wallet_transactions, platform_promotion_transactions, admin_logs FROM marketplace_app;
    -- Không có TRUNCATE trên các bảng trên vì chưa từng cấp.
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'security_app') THEN
    GRANT USAGE ON SCHEMA public TO security_app;
    -- Chỉ đọc: đơn hàng, đơn con, người dùng (không gồm password_hash), gian hàng, đánh giá.
    GRANT SELECT ON orders, sub_orders, sellers, product_reviews, seller_reviews TO security_app;
    GRANT SELECT (id, email, phone, full_name, is_active, created_at) ON users TO security_app;
    -- Đặc trưng nghiệp vụ ở thiết kế 4.6 cần thêm: dòng hàng, hồ sơ người mua (refusal_rate),
    -- lượt dùng voucher và địa chỉ (đơn COD cùng địa chỉ).
    GRANT SELECT ON order_items, buyer_profiles, voucher_usages, addresses TO security_app;
    -- Bốn bảng bảo mật: chưa có trong đặc tả V5 (đặc tả riêng). Khi thêm vào lược đồ,
    -- cấp SELECT, INSERT, UPDATE cho security_app tại tệp di trú đó.
    -- Không có quyền nào trên seller_wallets, wallet_transactions, withdrawals.
  END IF;
END
$$;
