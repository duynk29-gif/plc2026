const {
  db, admin, FieldValue, VALID_ROLES, ROLES,
  getUser, audit, s
} = require('./_lib');

const ts = v => (v && v.toDate ? v.toDate().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const u = await getUser(req);
  if (!u) return res.status(401).json({ ok: false, error: 'Chưa đăng nhập hoặc phiên đã hết hạn.' });

  const a = req.query.action;
  const b = req.body || {};
  const post = req.method === 'POST';
  const deny = () => res.status(403).json({ ok: false, error: 'Bạn không có thẩm quyền thực hiện thao tác này.' });

  try {
    if (a === 'overview') {
      const [teamsSnap, matchesSnap, staffSnap] = await Promise.all([
        db.collection('teams').select('status').get(),
        db.collection('matches').select('round').get(),
        u.role === 'SUPER_ADMIN' ? db.collection('staff').select('role', 'active').get() : Promise.resolve(null)
      ]);

      return res.json({
        ok: true,
        stats: {
          totalTeams: teamsSnap.size,
          totalMatches: matchesSnap.size,
          totalStaff: staffSnap ? staffSnap.size : null
        }
      });
    }

    if (['staff', 'staffCreate', 'staffUpdate', 'staffDelete', 'audit'].includes(a)) {
      if (u.role !== 'SUPER_ADMIN') return deny();
    }

    if (a === 'staff') {
      const snap = await db.collection('staff').get();
      const list = snap.docs
        .map(d => {
          const data = d.data();
          const role = VALID_ROLES.includes(data.role) ? data.role : 'REFEREE';
          return {
            uid: d.id,
            email: data.email || '',
            name: data.name || '',
            role,
            roleLabel: ROLES[role],
            active: data.active !== false,
            createdAt: ts(data.createdAt)
          };
        })
        .sort((x, y) => x.email.localeCompare(y.email));

      return res.json({
        ok: true,
        currentUid: u.uid,
        staff: list,
        roles: ROLES
      });
    }

    if (a === 'staffCreate' && post) {
      const email = s(b.email, 100).toLowerCase();
      const name = s(b.name, 60);
      const role = String(b.role || '').trim();
      const password = String(b.password || '');

      if (!name) return res.status(400).json({ ok: false, error: 'Vui lòng nhập họ tên.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ ok: false, error: 'Địa chỉ email không hợp lệ.' });
      }
      if (!VALID_ROLES.includes(role)) {
        return res.status(400).json({ ok: false, error: 'Vai trò phân quyền không hợp lệ.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ ok: false, error: 'Mật khẩu phải có tối thiểu 8 ký tự.' });
      }

      let userRecord;
      try {
        userRecord = await admin.auth().createUser({
          email,
          password,
          displayName: name,
          disabled: false
        });
      } catch (e) {
        return res.status(409).json({
          ok: false,
          error: e.code === 'auth/email-already-exists' ? 'Email này đã tồn tại trên hệ thống.' : 'Không thể tạo tài khoản Firebase.'
        });
      }

      await admin.auth().setCustomUserClaims(userRecord.uid, { role });

      await db.doc('staff/' + userRecord.uid).set({
        email,
        name,
        role,
        active: true,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: u.email
      });

      await audit(u, 'Tạo tài khoản quản trị', `${email} (${role})`);
      return res.json({ ok: true, message: `Đã tạo tài khoản ${email} với quyền ${ROLES[role]}.` });
    }

    if (a === 'staffUpdate' && post) {
      const targetUid = String(b.uid || '').replace(/\//g, '');
      if (!targetUid) return res.status(400).json({ ok: false, error: 'Thiếu mã người dùng.' });

      if (targetUid === u.uid) {
        return res.status(400).json({ ok: false, error: 'Không thể tự thay đổi quyền hoặc khóa chính tài khoản đang đăng nhập.' });
      }

      const ref = db.doc('staff/' + targetUid);
      const doc = await ref.get();
      if (!doc.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản.' });

      const upd = {};
      const authUpd = {};

      if (b.role !== undefined) {
        const nextRole = String(b.role || '').trim();
        if (!VALID_ROLES.includes(nextRole)) {
          return res.status(400).json({ ok: false, error: 'Vai trò không hợp lệ.' });
        }
        upd.role = nextRole;
        await admin.auth().setCustomUserClaims(targetUid, { role: nextRole });
      }

      if (typeof b.active === 'boolean') {
        upd.active = b.active;
        authUpd.disabled = !b.active;
      }

      if (Object.keys(upd).length) {
        upd.updatedAt = FieldValue.serverTimestamp();
        await ref.update(upd);
      }

      if (Object.keys(authUpd).length) {
        await admin.auth().updateUser(targetUid, authUpd);
      }

      if (upd.active === false || upd.role) {
        await admin.auth().revokeRefreshTokens(targetUid);
      }

      await audit(u, 'Cập nhật tài khoản', `${doc.data().email} → ${JSON.stringify(upd)}`);
      return res.json({ ok: true, message: 'Cập nhật tài khoản thành công.' });
    }

    if (a === 'staffDelete' && post) {
      const targetUid = String(b.uid || '').replace(/\//g, '');
      if (!targetUid) return res.status(400).json({ ok: false, error: 'Thiếu mã người dùng.' });

      if (targetUid === u.uid) {
        return res.status(400).json({ ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      }

      const ref = db.doc('staff/' + targetUid);
      const doc = await ref.get();
      if (!doc.exists) return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản.' });

      try {
        await admin.auth().deleteUser(targetUid);
      } catch (e) {}
      await ref.delete();

      await audit(u, 'Xóa tài khoản', doc.data().email);
      return res.json({ ok: true, message: `Đã xóa tài khoản ${doc.data().email}.` });
    }

    if (a === 'audit') {
      const snap = await db.collection('audit').orderBy('at', 'desc').limit(100).get();
      return res.json({
        ok: true,
        logs: snap.docs.map(d => {
          const x = d.data();
          return Object.assign({}, x, { at: ts(x.at) });
        })
      });
    }

    return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: 'Lỗi máy chủ nội bộ.' });
  }
};
