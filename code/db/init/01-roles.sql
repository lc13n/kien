-- Tài khoản cơ sở dữ liệu theo mục 6.3. Mật khẩu chỉ dùng cho môi trường phát triển;
-- môi trường thật đặt trong Secret. Quyền cụ thể cấp bằng GRANT trong tệp di trú Prisma.
CREATE ROLE marketplace_migrator LOGIN PASSWORD 'dev_migrator';
CREATE ROLE marketplace_app LOGIN PASSWORD 'dev_app';
CREATE ROLE security_app LOGIN PASSWORD 'dev_security';
ALTER DATABASE marketplace OWNER TO marketplace_migrator;
CREATE DATABASE marketplace_test OWNER marketplace_migrator;
