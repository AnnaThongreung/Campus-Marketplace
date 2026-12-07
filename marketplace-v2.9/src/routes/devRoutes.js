const express = require('express');
const { devPool } = require('../config/db');
const { requireDeveloper } = require('../middleware/auth');
const { ok, fail } = require('../utils/response');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

router.get('/dev/overview', requireDeveloper, wrap(async (req, res) => {
  const [info] = await devPool.query('SELECT VERSION() AS mysql_version, DATABASE() AS database_name');
  const [tables] = await devPool.query(
    `SELECT 'users' AS name, COUNT(*) AS n FROM users
     UNION ALL SELECT 'categories', COUNT(*) FROM categories
     UNION ALL SELECT 'products', COUNT(*) FROM products
     UNION ALL SELECT 'product_categories', COUNT(*) FROM product_categories
     UNION ALL SELECT 'product_images', COUNT(*) FROM product_images
     UNION ALL SELECT 'orders', COUNT(*) FROM orders
     UNION ALL SELECT 'reviews', COUNT(*) FROM reviews
     UNION ALL SELECT 'reports', COUNT(*) FROM reports
     UNION ALL SELECT 'saved_items', COUNT(*) FROM saved_items
     UNION ALL SELECT 'cart_items', COUNT(*) FROM cart_items
     UNION ALL SELECT 'payout_accounts', COUNT(*) FROM payout_accounts
     UNION ALL SELECT 'payout_change_requests', COUNT(*) FROM payout_change_requests
     UNION ALL SELECT 'payouts', COUNT(*) FROM payouts
     UNION ALL SELECT 'password_resets', COUNT(*) FROM password_resets`);
  const [triggers] = await devPool.query(
    `SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS table_name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event
       FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING DESC, TRIGGER_NAME`);
  const [routines] = await devPool.query(
    `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() ORDER BY ROUTINE_NAME`);
  const [roles] = await devPool.query('SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY role');
  return ok(res, { info: info[0], tables, triggers, routines, roles });
}));

// Run the stored procedure GetSellerSales for any seller (the same one the seller dashboard uses).
router.post('/dev/run-sales-summary', requireDeveloper, wrap(async (req, res) => {
  const id = Number(req.body.seller_id);
  if (!Number.isInteger(id) || id < 1) return fail(res, 400, 'Enter a seller id (a whole number).');
  const [sets] = await devPool.query('CALL GetSellerSales(?)', [id]);
  const totals = (sets[1] && sets[1][0]) || { total_completed_sales: 0, total_revenue: 0 };
  return ok(res, { products: sets[0] || [], total_completed_sales: Number(totals.total_completed_sales), total_revenue: Number(totals.total_revenue) });
}));

module.exports = router;
