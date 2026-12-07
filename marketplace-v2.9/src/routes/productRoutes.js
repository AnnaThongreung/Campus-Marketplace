const fs = require('fs');
const path = require('path');
const express = require('express');
const upload = require('../middleware/upload');
const { appPool } = require('../config/db');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { ok, fail } = require('../utils/response');
const { cleanText } = require('../utils/validators');

const router = express.Router();
const CONDITIONS = ['NEW', 'LIKE_NEW', 'GOOD', 'FAIR'];
const toId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const COVER = `(SELECT image_url FROM product_images i WHERE i.product_id = p.product_id ORDER BY i.sort_order, i.image_id LIMIT 1)`;
const RATING = `(SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.product_id = p.product_id)`;
const RCOUNT = `(SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.product_id)`;

router.get('/', wrap(async (req, res) => {
  const q = String(req.query.q ?? req.query.search ?? '').trim().slice(0, 100);
  const category = toId(req.query.category ?? req.query.category_id);
  const maxPrice = req.query.maxPrice ?? req.query.max_price;
  const minPrice = req.query.minPrice ?? req.query.min_price;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(48, Math.max(1, parseInt(req.query.limit, 10) || 12));
  const sort = { price_asc: 'p.price ASC, p.product_id DESC', price_desc: 'p.price DESC, p.product_id DESC' }[req.query.sort] || 'p.created_at DESC, p.product_id DESC';

  const where = ["p.status = 'AVAILABLE'", "u.account_status = 'ACTIVE'"];
  const params = [];
  if (q) {
    const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
    where.push('(p.product_name LIKE ? OR p.description LIKE ? OR p.other_category LIKE ?)');
    params.push(like, like, like);
  }
  const other = String(req.query.other ?? '').trim().slice(0, 50);
  if (other) { where.push('p.other_category LIKE ?'); params.push('%' + other.replace(/[\\%_]/g, (m) => '\\' + m) + '%'); }
  if (category) { where.push('EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.product_id AND pc.category_id = ?)'); params.push(category); }
  if (maxPrice !== undefined && maxPrice !== '' && Number.isFinite(Number(maxPrice))) { where.push('p.price <= ?'); params.push(Number(maxPrice)); }
  if (minPrice !== undefined && minPrice !== '' && Number.isFinite(Number(minPrice))) { where.push('p.price >= ?'); params.push(Number(minPrice)); }
  const W = where.join(' AND ');

  const [[{ total }]] = await appPool.query(`SELECT COUNT(*) AS total FROM products p JOIN users u ON u.user_id = p.seller_id WHERE ${W}`, params);
  const [items] = await appPool.query(
    `SELECT p.product_id, p.product_name, p.description, p.price, p.condition_status, p.other_category, p.status, p.created_at, p.seller_id,
            u.name AS seller_name, ${COVER} AS cover_image, ${RATING} AS avg_rating, ${RCOUNT} AS review_count
       FROM products p JOIN users u ON u.user_id = p.seller_id
      WHERE ${W} ORDER BY ${sort} LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return ok(res, { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
}));

/* ---------- One item (detail page) ---------- */
router.get('/:id', optionalAuth, wrap(async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid listing id.');
  const [rows] = await appPool.query(
    `SELECT p.*, u.name AS seller_name, u.created_at AS seller_since
       FROM products p JOIN users u ON u.user_id = p.seller_id WHERE p.product_id = ?`, [id]);
  const p = rows[0];
  const me = req.user;
  const mine = me && (me.user_id === p?.seller_id || me.role === 'ADMIN');
  if (!p || (!['AVAILABLE', 'SOLD'].includes(p.status) && !mine)) return fail(res, 404, 'Listing not found.');

  const [images] = await appPool.query('SELECT image_id, image_url FROM product_images WHERE product_id = ? ORDER BY sort_order, image_id', [id]);
  const [cats] = await appPool.query('SELECT c.category_id, c.category_name FROM product_categories pc JOIN categories c ON c.category_id = pc.category_id WHERE pc.product_id = ?', [id]);
  const [reviews] = await appPool.query(
    `SELECT r.buyer_id, r.rating, r.comment, r.created_at, u.name
       FROM reviews r JOIN users u ON u.user_id = r.buyer_id WHERE r.product_id = ? ORDER BY r.created_at DESC`, [id]);
  const avg = reviews.length ? Math.round((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length) * 10) / 10 : null;

  let isSaved = false, inBag = false, canReview = false, pendingOrder = false;
  if (me) {
    const uid = me.user_id;
    isSaved = (await appPool.query('SELECT 1 FROM saved_items WHERE user_id = ? AND product_id = ?', [uid, id]))[0].length > 0;
    inBag = (await appPool.query('SELECT 1 FROM cart_items WHERE user_id = ? AND product_id = ?', [uid, id]))[0].length > 0;
    const [done] = await appPool.query("SELECT 1 FROM orders WHERE buyer_id = ? AND product_id = ? AND order_status = 'COMPLETED'", [uid, id]);
    canReview = done.length > 0 && !reviews.some((r) => r.buyer_id === uid);
    pendingOrder = (await appPool.query("SELECT 1 FROM orders WHERE buyer_id = ? AND product_id = ? AND order_status = 'PENDING'", [uid, id]))[0].length > 0;
  }
  return ok(res, {
    product: { ...p, categories: cats, avg_rating: avg, review_count: reviews.length },
    images: images.map((i) => i.image_url), image_list: images, reviews,
    is_saved: isSaved, in_bag: inBag, can_review: canReview, has_pending_order: pendingOrder,
  });
}));

/* ---------- Post a new item ---------- */
router.post('/', requireAuth, upload.array('images', 5), async (req, res, next) => {
  const files = req.files || [];
  const cleanup = () => files.forEach((f) => fs.unlink(f.path, () => {}));
  let conn;
  try {
    const name = String(req.body.product_name || '').trim();
    const description = String(req.body.description || '').trim();
    const price = Math.round(Number(req.body.price) * 100) / 100;
    const cond = req.body.condition_status;
    let cats = req.body.category_ids;
    cats = cats == null ? [] : (Array.isArray(cats) ? cats : [cats]);
    cats = [...new Set(cats.map(Number).filter((n) => Number.isInteger(n) && n > 0))];

    const [oRows] = await appPool.query("SELECT category_id FROM categories WHERE category_name = 'Other'");
    const wantsOther = !!(oRows[0] && cats.includes(oRows[0].category_id));
    const otherText = cleanText(req.body.other_category);

    const problem =
      name.length < 2 || name.length > 100 ? 'Title must be 2 to 100 characters.' :
      !description || description.length > 5000 ? 'Please add a description (up to 5000 characters).' :
      !Number.isFinite(price) || price < 0 || price > 1000000 ? 'Price must be between 0 and 1,000,000.' :
      !CONDITIONS.includes(cond) ? 'Please choose a condition.' :
      cats.length === 0 ? 'Please choose at least one category.' :
      wantsOther && (otherText.length < 2 || otherText.length > 50) ? 'You chose Other: please type the category (2 to 50 characters).' : null;
    if (problem) { cleanup(); return fail(res, 400, problem); }

    conn = await appPool.getConnection();
    await conn.beginTransaction();
    const [r] = await conn.query(
      'INSERT INTO products (seller_id, product_name, description, price, condition_status, other_category) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.user_id, name, description, price, cond, wantsOther ? otherText : null]);
    for (const c of cats) await conn.query('INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)', [r.insertId, c]);
    for (let i = 0; i < files.length; i++) {
      await conn.query('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)', [r.insertId, '/uploads/' + files[i].filename, i]);
    }
    await conn.commit();
    return ok(res, { product_id: r.insertId }, 'Listing created', 201);
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    cleanup();
    if (err.errno === 1452) return fail(res, 400, 'One of the chosen categories does not exist.');
    next(err);
  } finally { if (conn) conn.release(); }
});

/* ---------- Edit my listing ---------- */
router.patch('/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid listing id.');
  const sets = [], vals = [];
  if (req.body.product_name !== undefined) {
    const n = String(req.body.product_name).trim();
    if (n.length < 2 || n.length > 100) return fail(res, 400, 'Title must be 2 to 100 characters.');
    sets.push('product_name = ?'); vals.push(n);
  }
  if (req.body.description !== undefined) {
    const d = String(req.body.description).trim();
    if (!d || d.length > 5000) return fail(res, 400, 'Please add a description (up to 5000 characters).');
    sets.push('description = ?'); vals.push(d);
  }
  if (req.body.price !== undefined) {
    const price = Math.round(Number(req.body.price) * 100) / 100;
    if (!Number.isFinite(price) || price < 0 || price > 1000000) return fail(res, 400, 'Price must be between 0 and 1,000,000.');
    sets.push('price = ?'); vals.push(price);
  }
  if (!sets.length) return fail(res, 400, 'Nothing to change.');
  const [r] = await appPool.query(`UPDATE products SET ${sets.join(', ')} WHERE product_id = ? AND seller_id = ? AND status = 'AVAILABLE'`, [...vals, id, req.user.user_id]);
  if (r.affectedRows === 0) return fail(res, 403, 'You can only edit your own available listings.');
  return ok(res, null, 'Listing updated');
}));

/* ---------- Photos of my listing: add, remove, choose the cover ---------- */
const ownListing = async (id, userId) => (await appPool.query('SELECT status FROM products WHERE product_id = ? AND seller_id = ?', [id, userId]))[0][0];
const EDITABLE = ['AVAILABLE', 'SOLD'];
const removeFile = (url) => { if (/^\/uploads\/[\w.-]+$/.test(url)) fs.unlink(path.join(process.cwd(), 'storage', url), () => {}); };

router.post('/:id/images', requireAuth, upload.array('images', 5), async (req, res, next) => {
  const files = req.files || [];
  const cleanup = () => files.forEach((f) => fs.unlink(f.path, () => {}));
  try {
    const id = toId(req.params.id);
    if (!id) { cleanup(); return fail(res, 400, 'Invalid listing id.'); }
    const mine = await ownListing(id, req.user.user_id);
    if (!mine) { cleanup(); return fail(res, 403, 'You can only change the photos of your own listings.'); }
    if (!EDITABLE.includes(mine.status)) { cleanup(); return fail(res, 403, 'This listing cannot be edited.'); }
    if (!files.length) return fail(res, 400, 'Choose at least one photo.');
    const [c] = await appPool.query('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), -1) AS top FROM product_images WHERE product_id = ?', [id]);
    if (c[0].n + files.length > 5) { cleanup(); return fail(res, 400, `A listing can have 5 photos and this one has ${c[0].n}.`); }
    for (let i = 0; i < files.length; i++) {
      await appPool.query('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)', [id, '/uploads/' + files[i].filename, Number(c[0].top) + 1 + i]);
    }
    return ok(res, null, 'Photos added', 201);
  } catch (err) { cleanup(); next(err); }
});

router.post('/:id/images/:imageId/replace', requireAuth, upload.single('image'), async (req, res, next) => {
  const file = req.file;
  const cleanup = () => { if (file) fs.unlink(file.path, () => {}); };
  try {
    const id = toId(req.params.id), imageId = toId(req.params.imageId);
    if (!id || !imageId) { cleanup(); return fail(res, 400, 'Invalid id.'); }
    const mine = await ownListing(id, req.user.user_id);
    if (!mine) { cleanup(); return fail(res, 403, 'You can only change the photos of your own listings.'); }
    if (!EDITABLE.includes(mine.status)) { cleanup(); return fail(res, 403, 'This listing cannot be edited.'); }
    if (!file) return fail(res, 400, 'Choose a photo.');
    const [rows] = await appPool.query('SELECT image_url FROM product_images WHERE image_id = ? AND product_id = ?', [imageId, id]);
    if (!rows[0]) { cleanup(); return fail(res, 404, 'Photo not found.'); }
    await appPool.query('UPDATE product_images SET image_url = ? WHERE image_id = ? AND product_id = ?', ['/uploads/' + file.filename, imageId, id]);   // same place, new picture
    removeFile(rows[0].image_url);
    return ok(res, null, 'Photo replaced');
  } catch (err) { cleanup(); next(err); }
});

router.delete('/:id/images/:imageId', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id), imageId = toId(req.params.imageId);
  if (!id || !imageId) return fail(res, 400, 'Invalid id.');
  const mine = await ownListing(id, req.user.user_id);
  if (!mine) return fail(res, 403, 'You can only change the photos of your own listings.');
  if (!EDITABLE.includes(mine.status)) return fail(res, 403, 'This listing cannot be edited.');
  const [rows] = await appPool.query('SELECT image_url FROM product_images WHERE image_id = ? AND product_id = ?', [imageId, id]);
  if (!rows[0]) return fail(res, 404, 'Photo not found.');
  await appPool.query('DELETE FROM product_images WHERE image_id = ? AND product_id = ?', [imageId, id]);
  removeFile(rows[0].image_url);
  return ok(res, null, 'Photo removed');
}));

router.patch('/:id/images/:imageId/cover', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id), imageId = toId(req.params.imageId);
  if (!id || !imageId) return fail(res, 400, 'Invalid id.');
  const mine = await ownListing(id, req.user.user_id);
  if (!mine) return fail(res, 403, 'You can only change the photos of your own listings.');
  if (!EDITABLE.includes(mine.status)) return fail(res, 403, 'This listing cannot be edited.');
  const [rows] = await appPool.query('SELECT image_id FROM product_images WHERE product_id = ? ORDER BY sort_order, image_id', [id]);
  const ids = rows.map((r) => r.image_id);
  if (!ids.includes(imageId)) return fail(res, 404, 'Photo not found.');
  const order = [imageId, ...ids.filter((x) => x !== imageId)];                  // the chosen photo goes first = the cover
  for (let i = 0; i < order.length; i++) await appPool.query('UPDATE product_images SET sort_order = ? WHERE image_id = ?', [i, order[i]]);
  return ok(res, null, 'Cover photo changed');
}));

/* ---------- Delete my listing ----------
   Nobody ordered it  -> the row (and its photos, categories, saves, bag entries, reports) is really DELETED.
   It has orders      -> it is only hidden (ARCHIVED), because past orders and payouts must keep their history. */
router.delete('/:id', requireAuth, wrap(async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid listing id.');
  const conn = await appPool.getConnection();
  let files = [];
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT status FROM products WHERE product_id = ? AND seller_id = ? FOR UPDATE', [id, req.user.user_id]);
    if (!rows[0]) { await conn.rollback(); return fail(res, 403, 'You can only delete your own listings.'); }
    if (rows[0].status !== 'AVAILABLE') { await conn.rollback(); return fail(res, 403, 'Only available listings can be deleted.'); }
    const [[cnt]] = await conn.query('SELECT COUNT(*) AS n FROM orders WHERE product_id = ?', [id]);
    if (cnt.n === 0) {
      const [imgs] = await conn.query('SELECT image_url FROM product_images WHERE product_id = ?', [id]);
      files = imgs.map((x) => x.image_url).filter((u) => /^\/uploads\/[\w.-]+$/.test(u));
      await conn.query('DELETE FROM products WHERE product_id = ? AND seller_id = ?', [id, req.user.user_id]);
      await conn.commit();
      files.forEach((u) => fs.unlink(path.join(process.cwd(), 'storage', u), () => {}));      // remove the photo files too
      return ok(res, { deleted: true }, 'Listing deleted');
    }
    await conn.query("UPDATE products SET status = 'ARCHIVED' WHERE product_id = ? AND seller_id = ?", [id, req.user.user_id]);
    await conn.query("UPDATE orders SET order_status = 'CANCELLED' WHERE product_id = ? AND order_status = 'PENDING'", [id]);
    await conn.query('DELETE FROM cart_items WHERE product_id = ?', [id]);
    await conn.commit();
    return ok(res, { deleted: false, archived: true }, 'This item has orders, so it was hidden instead of erased');
  } catch (err) { await conn.rollback().catch(() => {}); throw err; }
  finally { conn.release(); }
}));

module.exports = router;
