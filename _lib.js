const admin = require('firebase-admin');

if (!admin.apps.length) {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  if (projectId && clientEmail && privateKey) {
    admin.initializeApp({
      credential: admin.credential.cert({ projectId, clientEmail, privateKey })
    });
  }
}

const db = admin.apps.length ? admin.firestore() : null;
const FieldValue = admin.firestore.FieldValue;

const VALID_ROLES = ['SUPER_ADMIN', 'ORGANIZER', 'REFEREE'];

const ROLES = {
  SUPER_ADMIN: 'Super Admin',
  ORGANIZER: 'Ban tổ chức',
  REFEREE: 'Trọng tài'
};

const PERMS = {
  SUPER_ADMIN: ['*'],
  ORGANIZER: ['teams', 'status', 'matches_confirm', 'announcements', 'export'],
  REFEREE: ['matches_assigned', 'score_submit']
};

const s = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200);

async function resolveVerifiedUser(decoded) {
  if (!db) return null;
  const email = String(decoded.email || '').toLowerCase();

  // 1. Kiểm tra Super Admin gốc qua biến môi trường OWNER_EMAIL
  const owners = String(process.env.OWNER_EMAIL || '')
    .toLowerCase()
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);

  if (owners.includes(email)) {
    if (decoded.role !== 'SUPER_ADMIN') {
      await admin.auth().setCustomUserClaims(decoded.uid, { role: 'SUPER_ADMIN' });
    }
    return { uid: decoded.uid, email, name: decoded.name || email, role: 'SUPER_ADMIN' };
  }

  // 2. Kiểm tra hồ sơ trên Firestore staff/{uid} và đồng bộ Custom Claims
  const sd = await db.doc('staff/' + decoded.uid).get();
  if (!sd.exists || sd.data().active === false) return null;

  const role = String(sd.data().role || decoded.role || '').trim();
  if (!VALID_ROLES.includes(role)) return null;

  if (decoded.role !== role) {
    await admin.auth().setCustomUserClaims(decoded.uid, { role });
  }

  return {
    uid: decoded.uid,
    email,
    name: sd.data().name || decoded.name || email,
    role
  };
}

async function getUser(req) {
  if (!admin.apps.length) return null;
  try {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      const dec = await admin.auth().verifyIdToken(idToken, true);
      return await resolveVerifiedUser(dec);
    }

    const m = /(?:^|;\s*)sess=([^;]+)/.exec(req.headers.cookie || '');
    if (!m) return null;
    const dec = await admin.auth().verifySessionCookie(m[1], true);
    return await resolveVerifiedUser(dec);
  } catch (e) {
    return null;
  }
}

async function audit(u, action, detail) {
  if (!db || !u) return;
  try {
    await db.collection('audit').add({
      at: FieldValue.serverTimestamp(),
      email: u.email,
      role: u.role,
      action,
      detail: String(detail || '').slice(0, 300)
    });
  } catch (e) {
    console.error(e);
  }
}

module.exports = {
  admin,
  db,
  FieldValue,
  VALID_ROLES,
  ROLES,
  PERMS,
  getUser,
  audit,
  s
};
