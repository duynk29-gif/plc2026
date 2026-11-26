const { db } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
  if (!db) {
    return res.json({ counts: { teams: 0, members: 0 }, matches: [], groups: {}, teams: [], updated: 'Chưa cấu hình DB' });
  }
  try {
    const [teamsSnap, matchesSnap] = await Promise.all([
      db.collection('teams').get(),
      db.collection('matches').get()
    ]);
    const teams = teamsSnap.docs.map(d => ({ name: d.data().teamName || '', khoa: d.data().khoa || '' }));
    const matches = matchesSnap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    return res.json({
      counts: { teams: teams.length, members: 0 },
      matches,
      groups: {},
      teams,
      updated: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
    });
  } catch (e) {
    return res.json({ counts: { teams: 0, members: 0 }, matches: [], groups: {}, teams: [], updated: '' });
  }
};
