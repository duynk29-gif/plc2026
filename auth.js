const { admin, getUser, audit, PERMS, ROLES } = require('./_lib');
const COOKIE = 'HttpOnly; Secure; SameSite=Strict; Path=/';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (!admin.apps.length || !process.env.FIREBASE_WEB_API_KEY) {
    return res.status(500).json({
      ok: false,
      error: 'Máy chủ chưa cấu hình đủ biến môi trường Firebase (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, FIREBASE_WEB_API_KEY).'
    });
  }

  const a = req.query.action;

  try {
    if (a === 'me') {
      const u = await getUser(req);
      return res.json({
        authenticated: !!u,
        user: u
          ? {
              uid: u.uid,
              email: u.email,
              name: u.name,
              role: u.role,
              roleLabel: ROLES[u.role] || u.role,
              perms: PERMS[u.role] || []
            }
          : null
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    if (a === 'logout') {
      const u = await getUser(req);
      if (u) await audit(u, 'Đăng xuất hệ thống', '');
      res.setHeader('Set-Cookie', 'sess=; Max-Age=0; ' + COOKIE);
      return res.json({ ok: true });
    }

    if (a === 'login') {
      const b = req.body || {};
      const email = String(b.email || '').trim();
      const password = String(b.password || '');

      if (!email || !password) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ email và mật khẩu.' });
      }

      const r = await fetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' +
          process.env.FIREBASE_WEB_API_KEY,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true })
        }
      );

      const j = await r.json();
      if (!r.ok) {
        const msg =
          j?.error?.message === 'USER_DISABLED'
            ? 'Tài khoản này đã bị khóa.'
            : 'Email hoặc mật khẩu không chính xác.';
        return res.status(401).json({ ok: false, error: msg });
      }

      const cookie = await admin.auth().createSessionCookie(j.idToken, { expiresIn: 8 * 3600 * 1000 });
      req.headers.cookie = 'sess=' + cookie;

      const u = await getUser(req);
      if (!u) {
        return res.status(403).json({
          ok: false,
          error: 'Truy cập bị từ chối: Tài khoản chưa được cấp quyền quản trị (kiểm tra OWNER_EMAIL hoặc danh sách nhân sự).'
        });
      }

      res.setHeader('Set-Cookie', 'sess=' + cookie + '; Max-Age=' + 8 * 3600 + '; ' + COOKIE);
      await audit(u, 'Đăng nhập hệ thống', u.role);
      return res.json({ ok: true, role: u.role });
    }

    return res.status(400).json({ ok: false, error: 'Yêu cầu không hợp lệ.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: 'Lỗi hệ thống xác thực.' });
  }
};
