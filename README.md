# POLY CHAMPION CUP 2026 (PLC-2026)

Hệ thống giải bóng đá sinh viên FPT Polytechnic Đồng Nai (GitHub → Firestore → Vercel).

## Cấu trúc thư mục phẳng
- `index.html`: Website công khai dành cho sinh viên.
- `admin.html`: Cổng quản trị & phân quyền 3 cấp (`SUPER_ADMIN`, `ORGANIZER`, `REFEREE`).
- `api/_lib.js`: Kết nối Firebase Admin SDK, xác thực ID Token / Session Cookie & Custom Claims.
- `api/auth.js`: API đăng nhập, đăng xuất & kiểm tra phiên.
- `api/admin.js`: API quản trị (Dashboard tổng quan & Quản lý tài khoản 3 cấp).
- `api/config.js` & `api/public.js`: API dữ liệu công khai cho trang sinh viên.
