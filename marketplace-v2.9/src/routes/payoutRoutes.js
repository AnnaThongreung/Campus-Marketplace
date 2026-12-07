
const express = require('express');
const { appPool, adminPool } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { ok, fail } = require('../utils/response');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const toId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const uid = (req) => Number(req.user.user_id);

const RATE = (() => { const r = Number(process.env.COMMISSION_RATE); return Number.isFinite(r) && r >= 0 && r < 1 ? r : 0.10; })();
const BANKS = ['Kasikornbank (K-Bank)', 'Siam Commercial Bank (SCB)', 'Bangkok Bank', 'Krungthai Bank',
  'Bank of Ayudhya (Krungsri)', 'TMBThanachart Bank (ttb)', 'Government Savings Bank (GSB)'];

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const pad = (n) => String(n).padStart(2, '0');
function range(month) {
  const [y, m] = month.split('-').map(Number);
  const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
  return { start: `${y}-${pad(m)}-01 00:00:00`, end: `${ny}-${pad(nm)}-01 00:00:00`, last: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}
const cents = (n) => Math.round(Number(n) * 100);
const commissionOf = (price, rate) => Math.round(cents(price) * rate) / 100;      // per sale, rounded to the satang
const money2 = (n) => Math.round(n * 100) / 100;
const currentMonth = async (pool) => (await pool.query("SELECT DATE_FORMAT(NOW(), '%Y-%m') AS m"))[0][0].m;

const SALES_SQL = `SELECT o.order_id, o.price_at_order, o.completed_at, p.product_id, p.product_name, b.name AS buyer_name
    FROM orders o JOIN products p ON p.product_id = o.product_id JOIN users b ON b.user_id = o.buyer_id
   WHERE p.seller_id = ? AND o.order_status = 'COMPLETED' AND o.payment_status = 'PAID'
     AND o.completed_at >= ? AND o.completed_at < ? ORDER BY o.completed_at DESC, o.order_id DESC`;

async function salesFor(pool, sellerId, month, rate) {
  const { start, end } = range(month);
  const [rows] = await pool.query(SALES_SQL, [sellerId, start, end]);
  const sales = rows.map((r) => { const c = commissionOf(r.price_at_order, rate); return { ...r, commission: c, payout: money2(Number(r.price_at_order) - c) }; });
  const gross = money2(sales.reduce((a, s) => a + Number(s.price_at_order), 0));
  const commission = money2(sales.reduce((a, s) => a + s.commission, 0));
  return { sales, gross, commission, net: money2(gross - commission) };
}

/* ================= seller: earnings page ================= */
router.get('/seller/earnings', requireAuth, wrap(async (req, res) => {
  const cur = await currentMonth(appPool);
  const month = MONTH_RE.test(req.query.month || '') ? req.query.month : cur;
  if (month > cur) return fail(res, 400, 'That month has not happened yet.');
  const [[payout]] = [await appPool.query('SELECT * FROM payouts WHERE seller_id = ? AND payout_month = ?', [uid(req), month]).then((r) => [r[0][0] || null])];
  const rate = payout ? Number(payout.commission_rate) : RATE;
  const t = await salesFor(appPool, uid(req), month, rate);
  const [acc] = await appPool.query('SELECT bank_name, account_holder, account_last4 FROM payout_accounts WHERE user_id = ?', [uid(req)]);
  const [cr] = await appPool.query("SELECT request_id, bank_name, account_holder, account_last4, created_at FROM payout_change_requests WHERE user_id = ? AND request_status = 'PENDING' ORDER BY request_id DESC LIMIT 1", [uid(req)]);
  const [history] = await appPool.query('SELECT payout_month, sales_count, gross, commission, net, payout_status, paid_at, paid_to FROM payouts WHERE seller_id = ? ORDER BY payout_month DESC', [uid(req)]);
  return ok(res, {
    month, current_month: cur, rate, is_estimate: !payout, paid_around: range(month).last,
    sales_count: t.sales.length, gross: t.gross, commission: t.commission, net: t.net,
    payout_status: payout ? payout.payout_status : null, paid_at: payout ? payout.paid_at : null,
    account: acc[0] || null, change_request: cr[0] || null, history, sales: t.sales, banks: BANKS,
  });
}));

router.get('/seller/earnings.csv', requireAuth, wrap(async (req, res) => {
  const cur = await currentMonth(appPool);
  const month = MONTH_RE.test(req.query.month || '') ? req.query.month : cur;
  const [[payout]] = [await appPool.query('SELECT commission_rate FROM payouts WHERE seller_id = ? AND payout_month = ?', [uid(req), month]).then((r) => [r[0][0] || null])];
  const t = await salesFor(appPool, uid(req), month, payout ? Number(payout.commission_rate) : RATE);
  const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };   // stops spreadsheet formula injection
  const lines = [['Date', 'Order', 'Item', 'Buyer', 'Sale (THB)', 'Commission (THB)', 'Your payout (THB)'].map(esc).join(',')];
  t.sales.forEach((s) => lines.push([new Date(s.completed_at).toISOString().slice(0, 10), s.order_id, s.product_name, s.buyer_name, s.price_at_order.toFixed(2), s.commission.toFixed(2), s.payout.toFixed(2)].map(esc).join(',')));
  lines.push(['Total', '', '', '', t.gross.toFixed(2), t.commission.toFixed(2), t.net.toFixed(2)].map(esc).join(','));
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="earnings-${month}.csv"`);
  return res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
}));

/* ================= seller: payout account ================= */
// First time: saved straight away. After that: a change REQUEST that an administrator must confirm.
router.post('/seller/payout-account', requireAuth, wrap(async (req, res) => {
  const bank = String(req.body.bank_name || ''), holder = String(req.body.account_holder || '').trim();
  const number = String(req.body.account_number || '').replace(/[\s-]/g, '');
  if (!BANKS.includes(bank)) return fail(res, 400, 'Please choose a bank from the list.');
  if (holder.length < 2 || holder.length > 100) return fail(res, 400, 'Please enter the account holder name.');
  if (!/^\d{10,15}$/.test(number)) return fail(res, 400, 'The account number must be 10 to 15 digits.');
  const last4 = number.slice(-4);                       // the rest of the number is thrown away on purpose
  const [existing] = await appPool.query('SELECT 1 FROM payout_accounts WHERE user_id = ?', [uid(req)]);
  if (!existing.length) {
    await appPool.query('INSERT INTO payout_accounts (user_id, bank_name, account_holder, account_last4) VALUES (?, ?, ?, ?)', [uid(req), bank, holder, last4]);
    return ok(res, { applied: true }, 'Payout account saved', 201);
  }
  const [pending] = await appPool.query("SELECT 1 FROM payout_change_requests WHERE user_id = ? AND request_status = 'PENDING'", [uid(req)]);
  if (pending.length) return fail(res, 409, 'You already have a change request waiting for review.');
  await appPool.query('INSERT INTO payout_change_requests (user_id, bank_name, account_holder, account_last4) VALUES (?, ?, ?, ?)', [uid(req), bank, holder, last4]);
  return ok(res, { applied: false, pending: true }, 'Change requested. We will confirm it is you before updating.', 201);
}));

/* ================= admin ================= */
router.get('/admin/payouts', requireAdmin, wrap(async (req, res) => {
  const cur = await currentMonth(adminPool);
  const month = MONTH_RE.test(req.query.month || '') ? req.query.month : cur;
  const { start, end } = range(month);
  const [rows] = await adminPool.query(
    `SELECT p.seller_id, u.name AS seller_name, COUNT(*) AS sales_count, SUM(o.price_at_order) AS gross,
            SUM(ROUND(o.price_at_order * ?, 2)) AS commission,
            a.bank_name, a.account_holder, a.account_last4,
            py.payout_id, py.payout_status, py.paid_at, py.net AS paid_net, py.commission AS paid_commission, py.gross AS paid_gross
       FROM orders o JOIN products p ON p.product_id = o.product_id JOIN users u ON u.user_id = p.seller_id
       LEFT JOIN payout_accounts a ON a.user_id = p.seller_id
       LEFT JOIN payouts py ON py.seller_id = p.seller_id AND py.payout_month = ?
      WHERE o.order_status = 'COMPLETED' AND o.payment_status = 'PAID' AND o.completed_at >= ? AND o.completed_at < ?
      GROUP BY p.seller_id, u.name, a.bank_name, a.account_holder, a.account_last4, py.payout_id, py.payout_status, py.paid_at, py.net, py.commission, py.gross
      ORDER BY u.name`, [RATE, month, start, end]);
  const sellers = rows.map((r) => {
    const gross = r.payout_id ? Number(r.paid_gross) : Number(r.gross), commission = r.payout_id ? Number(r.paid_commission) : Number(r.commission);
    return { seller_id: r.seller_id, seller_name: r.seller_name, sales_count: Number(r.sales_count), gross, commission, net: money2(gross - commission),
      account: r.bank_name ? { bank_name: r.bank_name, account_holder: r.account_holder, account_last4: r.account_last4 } : null,
      payout_id: r.payout_id, payout_status: r.payout_status, paid_at: r.paid_at };
  });
  const sum = (k) => money2(sellers.reduce((a, s) => a + s[k], 0));
  return ok(res, { month, current_month: cur, rate: RATE, can_generate: month < cur, sellers,
    totals: { sales_count: sellers.reduce((a, s) => a + s.sales_count, 0), gross: sum('gross'), commission: sum('commission'), net: sum('net') } });
}));

// Create the payout rows for a finished month (safe to run twice: existing rows are kept).
router.post('/admin/payouts/generate', requireAdmin, wrap(async (req, res) => {
  const month = String(req.body.month || '');
  if (!MONTH_RE.test(month)) return fail(res, 400, 'Choose a month.');
  if (month >= await currentMonth(adminPool)) return fail(res, 400, 'Only finished months can be paid out.');
  const { start, end } = range(month);
  const count = async () => (await adminPool.query('SELECT COUNT(*) AS n FROM payouts WHERE payout_month = ?', [month]))[0][0].n;
  const before = await count();
  await adminPool.query(
    `INSERT INTO payouts (seller_id, payout_month, sales_count, gross, commission, net, commission_rate, paid_to)
     SELECT p.seller_id, ?, COUNT(*), SUM(o.price_at_order), SUM(ROUND(o.price_at_order * ?, 2)),
            SUM(o.price_at_order) - SUM(ROUND(o.price_at_order * ?, 2)), ?,
            (SELECT CONCAT(a.bank_name, ' ... ', a.account_last4) FROM payout_accounts a WHERE a.user_id = p.seller_id)
       FROM orders o JOIN products p ON p.product_id = o.product_id
      WHERE o.order_status = 'COMPLETED' AND o.payment_status = 'PAID' AND o.completed_at >= ? AND o.completed_at < ?
      GROUP BY p.seller_id
     ON DUPLICATE KEY UPDATE payout_id = payout_id`, [month, RATE, RATE, RATE, start, end]);
  const created = (await count()) - before;
  return ok(res, { created }, created ? `${created} payout(s) created` : 'Nothing new to create');
}));

router.post('/admin/payouts/:id/paid', requireAdmin, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid payout id.');
  const [[row]] = [await adminPool.query('SELECT payout_status, paid_to FROM payouts WHERE payout_id = ?', [id]).then((r) => [r[0][0]])];
  if (!row) return fail(res, 404, 'Payout not found.');
  if (row.payout_status === 'PAID') return fail(res, 409, 'Already marked as paid.');
  if (!row.paid_to) return fail(res, 409, 'This seller has not added a payout account yet.');
  await adminPool.query("UPDATE payouts SET payout_status = 'PAID', paid_at = NOW() WHERE payout_id = ? AND payout_status = 'PENDING'", [id]);
  return ok(res, null, 'Marked as paid');
}));

router.get('/admin/account-changes', requireAdmin, wrap(async (req, res) => {
  const [rows] = await adminPool.query(
    `SELECT r.request_id, r.user_id, u.name AS seller_name, u.email, r.bank_name, r.account_holder, r.account_last4, r.created_at,
            a.bank_name AS old_bank, a.account_last4 AS old_last4
       FROM payout_change_requests r JOIN users u ON u.user_id = r.user_id
       LEFT JOIN payout_accounts a ON a.user_id = r.user_id
      WHERE r.request_status = 'PENDING' ORDER BY r.created_at`);
  return ok(res, rows);
}));

router.post('/admin/account-changes/:id/:decision', requireAdmin, wrap(async (req, res) => {
  const id = toId(req.params.id), decision = req.params.decision;
  if (!id || !['approve', 'reject'].includes(decision)) return fail(res, 400, 'Invalid request.');
  const conn = await adminPool.getConnection();
  try {
    await conn.beginTransaction();
    const [[r]] = [await conn.query("SELECT * FROM payout_change_requests WHERE request_id = ? AND request_status = 'PENDING' FOR UPDATE", [id]).then((x) => [x[0][0]])];
    if (!r) { await conn.rollback(); return fail(res, 404, 'Request not found or already decided.'); }
    if (decision === 'approve') {
      await conn.query(`INSERT INTO payout_accounts (user_id, bank_name, account_holder, account_last4) VALUES (?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE bank_name = VALUES(bank_name), account_holder = VALUES(account_holder), account_last4 = VALUES(account_last4)`,
        [r.user_id, r.bank_name, r.account_holder, r.account_last4]);
    }
    await conn.query('UPDATE payout_change_requests SET request_status = ?, decided_at = NOW() WHERE request_id = ?', [decision === 'approve' ? 'APPROVED' : 'REJECTED', id]);
    await conn.commit();
    return ok(res, null, decision === 'approve' ? 'Bank details updated' : 'Request rejected');
  } catch (err) { await conn.rollback().catch(() => {}); throw err; }
  finally { conn.release(); }
}));

module.exports = router;
