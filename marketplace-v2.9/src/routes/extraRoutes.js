
const express = require('express');
const { appPool, adminPool } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { ok, fail } = require('../utils/response');
const { cleanText, addressProblem } = require('../utils/validators');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const toId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const uid = (req) => Number(req.user.user_id);

const COVER = `(SELECT image_url FROM product_images i WHERE i.product_id = p.product_id ORDER BY i.sort_order, i.image_id LIMIT 1)`;
const CARD = `p.product_id, p.product_name, p.description, p.price, p.condition_status, p.other_category, p.status, p.created_at, p.seller_id,
              u.name AS seller_name, ${COVER} AS cover_image`;

/* ================= categories (public) ================= */
router.get('/categories', wrap(async (req, res) => {
  const [rows] = await appPool.query("SELECT category_id, category_name FROM categories ORDER BY category_name = 'Other', category_name");
  return ok(res, rows);
}));

/* ================= saved items ================= */
router.get('/saved', requireAuth, wrap(async (req, res) => {
  const [rows] = await appPool.query(
    `SELECT ${CARD} FROM saved_items s JOIN products p ON p.product_id = s.product_id
       JOIN users u ON u.user_id = p.seller_id WHERE s.user_id = ? ORDER BY s.saved_at DESC`, [uid(req)]);
  return ok(res, rows);
}));
router.put('/saved/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  await appPool.query('INSERT IGNORE INTO saved_items (user_id, product_id) VALUES (?, ?)', [uid(req), id]);
  return ok(res, null, 'Saved');
}));
router.delete('/saved/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  await appPool.query('DELETE FROM saved_items WHERE user_id = ? AND product_id = ?', [uid(req), id]);
  return ok(res, null, 'Removed');
}));

/* ================= shopping bag ================= */
async function readBag(userId) {
  const [items] = await appPool.query(
    `SELECT ${CARD}, c.added_at FROM cart_items c JOIN products p ON p.product_id = c.product_id
       JOIN users u ON u.user_id = p.seller_id WHERE c.user_id = ? ORDER BY c.added_at DESC`, [userId]);
  const total = items.filter((i) => i.status === 'AVAILABLE').reduce((a, i) => a + Number(i.price), 0);
  return { items, count: items.length, total: Math.round(total * 100) / 100 };
}
router.get('/bag', requireAuth, wrap(async (req, res) => ok(res, await readBag(uid(req)))));

router.put('/bag/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  const [rows] = await appPool.query('SELECT seller_id, status FROM products WHERE product_id = ?', [id]);
  if (!rows[0]) return fail(res, 404, 'Listing not found.');
  if (rows[0].seller_id === uid(req)) return fail(res, 403, 'You cannot buy your own listing.');
  if (rows[0].status !== 'AVAILABLE') return fail(res, 409, 'This item is no longer available.');
  await appPool.query('INSERT IGNORE INTO cart_items (user_id, product_id) VALUES (?, ?)', [uid(req), id]);
  return ok(res, await readBag(uid(req)), 'Added to your bag');
}));
router.delete('/bag/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  await appPool.query('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', [uid(req), id]);
  return ok(res, await readBag(uid(req)), 'Removed from your bag');
}));

// Checkout: one order per item. Items that sold in the meantime are reported, not fatal.
router.post('/bag/checkout', requireAuth, wrap(async (req, res) => {
  const method = req.body.payment_method;
  if (!['PROMPTPAY', 'CARD'].includes(method)) return fail(res, 400, 'Please choose a payment method.');
  const fulfil = req.body.fulfillment_method;
  if (!['PICKUP', 'DELIVERY'].includes(fulfil)) return fail(res, 400, 'Please choose pickup or delivery.');
  const address = fulfil === 'DELIVERY' ? cleanText(req.body.delivery_address) : null;
  if (fulfil === 'DELIVERY' && addressProblem(address)) return fail(res, 400, 'Please enter the address to deliver to (10 to 300 characters).');
  const conn = await appPool.getConnection();
  try {
    const [items] = await conn.query(
      'SELECT c.product_id, p.product_name FROM cart_items c JOIN products p ON p.product_id = c.product_id WHERE c.user_id = ?', [uid(req)]);
    if (!items.length) return fail(res, 400, 'Your bag is empty.');
    const placed = [], failed = [];
    await conn.beginTransaction();
    for (const it of items) {
      try {
        // DEMO PAYMENT: no real money moves. A real payment provider (Omise, 2C2P, Stripe...) would be charged here
        // and the order created only after the provider confirms the payment.
        const [r] = await conn.query("INSERT INTO orders (buyer_id, product_id, payment_status, payment_method, paid_at, fulfillment_method, delivery_address) VALUES (?, ?, 'PAID', ?, NOW(), ?, ?)", [uid(req), it.product_id, method, fulfil, address]);
        // The sale is confirmed as soon as it is paid: the seller does not approve anything.
        // The triggers then check the payment, set completed_at and turn the product SOLD.
        await conn.query("UPDATE orders SET order_status = 'COMPLETED' WHERE order_id = ?", [r.insertId]);
        await conn.query('DELETE FROM cart_items WHERE product_id = ?', [it.product_id]);            // gone from everybody's bag
        const [pr] = await conn.query('SELECT price_at_order FROM orders WHERE order_id = ?', [r.insertId]);
        const [sl] = await conn.query('SELECT u.name, u.phone, u.address FROM products p JOIN users u ON u.user_id = p.seller_id WHERE p.product_id = ?', [it.product_id]);
        placed.push({ order_id: r.insertId, product_id: it.product_id, product_name: it.product_name, amount: pr[0].price_at_order,
          fulfillment_method: fulfil, seller_name: sl[0].name, seller_phone: sl[0].phone, seller_address: sl[0].address });
      } catch (err) {
        if (err.sqlState === '45000') failed.push({ product_id: it.product_id, product_name: it.product_name, reason: err.sqlMessage || err.message });
        else throw err;
      }
      await conn.query('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', [uid(req), it.product_id]);
    }
    await conn.commit();
    return ok(res, { placed, failed }, placed.length ? 'Order placed' : 'Nothing could be ordered', placed.length ? 201 : 200);
  } catch (err) { await conn.rollback().catch(() => {}); throw err; }
  finally { conn.release(); }
}));

/* ================= orders (buyer) ================= */
router.get('/orders/mine', requireAuth, wrap(async (req, res) => {
  const [rows] = await appPool.query(
    `SELECT o.order_id, o.order_status, o.payment_status, o.payment_method, o.price_at_order, o.ordered_at, o.fulfillment_method, o.delivery_address,
            p.product_id, p.product_name, p.seller_id, s.name AS seller_name, s.phone AS seller_phone, s.address AS seller_address, ${COVER} AS cover_image,
            EXISTS (SELECT 1 FROM reviews r WHERE r.buyer_id = o.buyer_id AND r.product_id = o.product_id) AS reviewed
       FROM orders o JOIN products p ON p.product_id = o.product_id JOIN users s ON s.user_id = p.seller_id
      WHERE o.buyer_id = ? ORDER BY o.ordered_at DESC, o.order_id DESC`, [uid(req)]);
  return ok(res, rows.map((r) => ({ ...r, reviewed: !!r.reviewed })));
}));

/* ================= seller side ================= */
router.patch('/products/:id/status', requireAuth, wrap(async (req, res) => {   // mark my item as sold
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  if (req.body.status !== 'SOLD') return fail(res, 400, 'Only SOLD can be set here.');
  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query("UPDATE products SET status = 'SOLD' WHERE product_id = ? AND seller_id = ? AND status = 'AVAILABLE'", [id, uid(req)]);
    if (r.affectedRows === 0) { await conn.rollback(); return fail(res, 403, 'You can only change your own available listings.'); }
    await conn.query("UPDATE orders SET order_status = 'CANCELLED' WHERE product_id = ? AND order_status = 'PENDING'", [id]);
    await conn.query('DELETE FROM cart_items WHERE product_id = ?', [id]);
    await conn.commit();
    return ok(res, null, 'Marked as sold');
  } catch (err) { await conn.rollback().catch(() => {}); throw err; }
  finally { conn.release(); }
}));

router.get('/seller/products', requireAuth, wrap(async (req, res) => {
  const [rows] = await appPool.query(
    `SELECT ${CARD}
       FROM products p JOIN users u ON u.user_id = p.seller_id
      WHERE p.seller_id = ? AND p.status <> 'REMOVED' ORDER BY p.created_at DESC, p.product_id DESC`, [uid(req)]);
  return ok(res, rows);
}));

router.get('/seller/orders', requireAuth, wrap(async (req, res) => {
  const [rows] = await appPool.query(
    `SELECT o.order_id, o.order_status, o.payment_status, o.price_at_order, o.ordered_at, o.buyer_id, o.product_id, o.fulfillment_method, o.delivery_address, o.buyer_phone,
            p.product_name, b.name AS buyer_name
       FROM orders o JOIN products p ON p.product_id = o.product_id JOIN users b ON b.user_id = o.buyer_id
      WHERE p.seller_id = ? ORDER BY o.ordered_at DESC, o.order_id DESC`, [uid(req)]);
  return ok(res, rows);
}));

router.get('/seller/sales', requireAuth, wrap(async (req, res) => {
  const [sets] = await appPool.query('CALL GetSellerSales(?)', [uid(req)]);
  const totals = (sets[1] && sets[1][0]) || { total_completed_sales: 0, total_revenue: 0 };
  return ok(res, { total_completed_sales: Number(totals.total_completed_sales), total_revenue: Number(totals.total_revenue), products: sets[0] || [] });
}));

/* ================= reviews and reports ================= */
router.post('/reviews', requireAuth, wrap(async (req, res) => {
  const pid = toId(req.body.product_id), rating = Number(req.body.rating);
  const comment = req.body.comment ? String(req.body.comment).trim().slice(0, 2000) : null;
  if (!pid) return fail(res, 400, 'product_id is required.');
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(res, 400, 'Rating must be 1 to 5.');
  try {
    await appPool.query('INSERT INTO reviews (buyer_id, product_id, rating, comment) VALUES (?, ?, ?, ?)', [uid(req), pid, rating, comment || null]);
  } catch (err) {
    if (err.errno === 1062) return fail(res, 409, 'You have already reviewed this item.');
    throw err;                       // trigger error "only review items you bought" is handled by the error handler
  }
  return ok(res, null, 'Review added', 201);
}));

router.post('/reports', requireAuth, wrap(async (req, res) => {
  const pid = toId(req.body.product_id), reason = String(req.body.reason ?? '').trim();
  if (!pid) return fail(res, 400, 'product_id is required.');
  if (!reason || reason.length > 255) return fail(res, 400, 'Please give a reason (max 255 characters).');
  try {
    await appPool.query('INSERT INTO reports (reporter_id, product_id, reason) VALUES (?, ?, ?)', [uid(req), pid, reason]);
  } catch (err) {
    if (err.errno === 1062) return fail(res, 409, 'You have already reported this listing.');
    throw err;
  }
  return ok(res, null, 'Report sent. Thank you!', 201);
}));

/* ================= admin ================= */
router.get('/admin/stats', requireAdmin, wrap(async (req, res) => {
  const [[s]] = await adminPool.query(
    `SELECT (SELECT COUNT(*) FROM users) AS users,
            (SELECT COUNT(*) FROM products WHERE status = 'AVAILABLE') AS active_listings,
            (SELECT COUNT(*) FROM orders) AS orders,
            (SELECT COUNT(*) FROM orders WHERE order_status = 'COMPLETED') AS completed_orders,
            (SELECT COUNT(*) FROM reports WHERE report_status = 'PENDING') AS pending_reports,
            (SELECT COUNT(*) FROM payout_change_requests WHERE request_status = 'PENDING') AS pending_bank_changes`);
  return ok(res, s);
}));

router.get('/admin/reports', requireAdmin, wrap(async (req, res) => {
  const status = ['PENDING', 'RESOLVED', 'DISMISSED'].includes(req.query.status) ? req.query.status : 'PENDING';
  const [rows] = await adminPool.query(
    `SELECT r.report_id, r.reason, r.report_status, r.created_at, r.product_id,
            p.product_name, p.status AS product_status, p.seller_id, s.name AS seller_name, u.name AS reporter
       FROM reports r JOIN products p ON p.product_id = r.product_id
       JOIN users s ON s.user_id = p.seller_id JOIN users u ON u.user_id = r.reporter_id
      WHERE r.report_status = ? ORDER BY r.created_at`, [status]);
  return ok(res, rows);
}));

router.post('/admin/products/:id/remove', requireAdmin, wrap(async (req, res) => {
  const id = toId(req.params.id); if (!id) return fail(res, 400, 'Invalid listing id.');
  const conn = await adminPool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query("UPDATE products SET status = 'REMOVED' WHERE product_id = ? AND status <> 'REMOVED'", [id]);
    if (r.affectedRows === 0) { await conn.rollback(); return fail(res, 404, 'Listing not found or already removed.'); }
    await conn.query("UPDATE reports SET report_status = 'RESOLVED' WHERE product_id = ? AND report_status = 'PENDING'", [id]);
    await conn.query("UPDATE orders SET order_status = 'CANCELLED' WHERE product_id = ? AND order_status = 'PENDING'", [id]);
    await conn.query('DELETE FROM cart_items WHERE product_id = ?', [id]);
    await conn.commit();
    return ok(res, null, 'Listing removed');
  } catch (err) { await conn.rollback().catch(() => {}); throw err; }
  finally { conn.release(); }
}));

router.patch('/admin/reports/:id', requireAdmin, wrap(async (req, res) => {
  const id = toId(req.params.id), st = req.body.report_status;
  if (!id) return fail(res, 400, 'Invalid report id.');
  if (!['RESOLVED', 'DISMISSED'].includes(st)) return fail(res, 400, 'Invalid report status.');
  const [r] = await adminPool.query('UPDATE reports SET report_status = ? WHERE report_id = ?', [st, id]);
  if (r.affectedRows === 0) return fail(res, 404, 'Report not found.');
  return ok(res, null, 'Report updated');
}));

router.get('/admin/users', requireAdmin, wrap(async (req, res) => {
  const [rows] = await adminPool.query(
    `SELECT u.user_id, u.name, u.email, u.role, u.account_status, u.created_at,
            (SELECT COUNT(*) FROM products p WHERE p.seller_id = u.user_id AND p.status = 'AVAILABLE') AS listings
       FROM users u ORDER BY u.user_id`);
  return ok(res, rows);
}));

router.patch('/admin/users/:id', requireAdmin, wrap(async (req, res) => {
  const id = toId(req.params.id), st = req.body.account_status;
  if (!id) return fail(res, 400, 'Invalid user id.');
  if (!['ACTIVE', 'SUSPENDED'].includes(st)) return fail(res, 400, 'Invalid account status.');
  const [r] = await adminPool.query("UPDATE users SET account_status = ? WHERE user_id = ? AND role = 'USER'", [st, id]);
  if (r.affectedRows === 0) return fail(res, 403, 'Only normal users can be suspended, or the user was not found.');
  return ok(res, null, 'User updated');
}));

router.get('/admin/orders', requireAdmin, wrap(async (req, res) => {
  const [rows] = await adminPool.query(
    `SELECT o.order_id, o.order_status, o.price_at_order, o.ordered_at, p.product_id, p.product_name,
            b.name AS buyer_name, s.name AS seller_name
       FROM orders o JOIN products p ON p.product_id = o.product_id
       JOIN users b ON b.user_id = o.buyer_id JOIN users s ON s.user_id = p.seller_id
      ORDER BY o.ordered_at DESC, o.order_id DESC LIMIT 200`);
  return ok(res, rows);
}));

module.exports = router;
