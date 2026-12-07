USE campus_marketplace;

DROP PROCEDURE IF EXISTS load_demo_data;
DELIMITER $$
CREATE PROCEDURE load_demo_data(IN p_admin VARCHAR(100), IN p_developer VARCHAR(100), IN p_user VARCHAR(100))
BEGIN
  DECLARE v_admin INT; DECLARE v_dev INT; DECLARE v_user INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  SELECT user_id INTO v_admin FROM users WHERE email = LOWER(TRIM(p_admin));
  SELECT user_id INTO v_dev   FROM users WHERE email = LOWER(TRIM(p_developer));
  SELECT user_id INTO v_user  FROM users WHERE email = LOWER(TRIM(p_user));
  IF v_admin IS NULL OR v_dev IS NULL OR v_user IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Email not found. Sign up all 3 accounts on the website first, then check the 3 emails in the CALL at the bottom.';
  END IF;
  IF v_admin = v_dev OR v_admin = v_user OR v_dev = v_user THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Use three DIFFERENT emails (admin, developer, user).';
  END IF;

  UPDATE users SET role = 'ADMIN',     account_status = 'ACTIVE' WHERE user_id = v_admin;
  UPDATE users SET role = 'DEVELOPER', account_status = 'ACTIVE' WHERE user_id = v_dev;
  UPDATE users SET role = 'USER',      account_status = 'ACTIVE' WHERE user_id = v_user;

  DELETE FROM payouts; DELETE FROM payout_change_requests; DELETE FROM payout_accounts;
  DELETE FROM cart_items; DELETE FROM saved_items; DELETE FROM reports; DELETE FROM reviews; DELETE FROM orders;
  DELETE FROM product_images; DELETE FROM product_categories; DELETE FROM products; DELETE FROM categories;
  ALTER TABLE categories AUTO_INCREMENT = 1;  ALTER TABLE products AUTO_INCREMENT = 1;
  ALTER TABLE product_images AUTO_INCREMENT = 1;  ALTER TABLE orders AUTO_INCREMENT = 1;
  ALTER TABLE reviews AUTO_INCREMENT = 1;  ALTER TABLE reports AUTO_INCREMENT = 1;
  ALTER TABLE payouts AUTO_INCREMENT = 1;  ALTER TABLE payout_change_requests AUTO_INCREMENT = 1;

  START TRANSACTION;
  INSERT INTO categories (category_name) VALUES ('Textbooks'), ('Electronics'), ('Furniture'), ('Stationery'), ('Clothing'), ('Other');

  INSERT INTO products (seller_id, product_name, description, price, condition_status) VALUES
   (v_user, 'Calculus: Early Transcendentals', 'Stewart 8th edition, light highlighting in ch.1-3.', 450.00, 'GOOD'),
   (v_user, 'Scientific Calculator Casio fx-991', 'Works perfectly, comes with cover.',              350.00, 'LIKE_NEW'),
   (v_dev,  'Study Desk Lamp',                 'LED, 3 brightness levels, USB powered.',             120.00, 'GOOD'),
   (v_dev,  'Database System Concepts',        'Silberschatz 7th edition, no markings.',             600.00, 'LIKE_NEW'),
   (v_user, 'Mini Fridge 50L',                 'Fits in a dorm room, 1 year old.',                  2500.00, 'GOOD'),
   (v_dev,  'Wireless Mouse Logitech',         'Battery included, small scratch on side.',           250.00, 'FAIR'),
   (v_dev,  'Bookshelf 4-tier',                'White wood, easy to disassemble.',                   800.00, 'GOOD'),
   (v_user, 'Highlighter Set (12 colours)',    'Unopened pack.',                                      90.00, 'NEW');
  INSERT INTO products (seller_id, product_name, description, price, condition_status, other_category)
   VALUES (v_user, 'Yoga Mat', 'Non-slip 6 mm mat, used twice.', 180.00, 'LIKE_NEW', 'Sports');   -- category Other, typed: Sports
  INSERT INTO product_categories (product_id, category_id) VALUES
   (1,1), (2,2), (2,4), (3,2), (3,3), (4,1), (5,2), (5,3), (6,2), (7,3), (8,4), (9,6);
  INSERT INTO product_images (product_id, image_url, sort_order) VALUES
   (1, '/images/calculus_1.svg', 0), (1, '/images/calculus_2.svg', 1), (2, '/images/calculator_1.svg', 0),
   (3, '/images/lamp_1.svg', 0), (4, '/images/dbbook_1.svg', 0), (5, '/images/fridge_1.svg', 0),
   (6, '/images/mouse_1.svg', 0), (7, '/images/shelf_1.svg', 0), (8, '/images/highlighters_1.svg', 0), (9, '/images/yoga_1.svg', 0);

  INSERT INTO orders (buyer_id, product_id, payment_status, payment_method, paid_at, fulfillment_method, delivery_address) VALUES
   (v_dev,   1, 'PAID', 'PROMPTPAY', NOW(), 'PICKUP',   NULL),                                             
   (v_admin, 3, 'PAID', 'CARD',      NOW(), 'DELIVERY', (SELECT address FROM users WHERE user_id = v_admin)), 
   (v_user,  7, 'PAID', 'CARD',      NOW(), 'PICKUP',   NULL);                                             
  UPDATE orders SET order_status = 'COMPLETED' WHERE order_id IN (1, 2, 3);   

  INSERT INTO reviews (buyer_id, product_id, rating, comment) VALUES
   (v_dev,   1, 5, 'Book exactly as described, quick handover on campus.'),
   (v_admin, 3, 4, 'Lamp works well, a bit smaller than expected.');

  INSERT INTO saved_items (user_id, product_id) VALUES (v_user, 4), (v_user, 6), (v_admin, 8);
  INSERT INTO reports (reporter_id, product_id, reason) VALUES
   (v_dev,  5, 'Price seems too good to be true'),
   (v_user, 6, 'Photo looks copied from an online shop');

  INSERT INTO payout_accounts (user_id, bank_name, account_holder, account_last4)
    SELECT user_id, 'Siam Commercial Bank (SCB)', name, '4321' FROM users WHERE user_id = v_user
    UNION ALL SELECT user_id, 'Kasikornbank (K-Bank)', name, '8765' FROM users WHERE user_id = v_dev;
  INSERT INTO payouts (seller_id, payout_month, sales_count, gross, commission, net, commission_rate, paid_to, payout_status, paid_at)
  VALUES (v_user, DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m'), 2, 700.00, 70.00, 630.00, 0.1000,
          'Siam Commercial Bank (SCB) ... 4321', 'PAID', DATE_SUB(NOW(), INTERVAL 20 DAY));
  COMMIT;
END$$
DELIMITER ;

CALL load_demo_data(
  'ADMIN@g.siit.tu.ac.th',        
  'DEVELOPER@g.siit.tu.ac.th',    
  '6722770805@g.siit.tu.ac.th'       
);
DROP PROCEDURE IF EXISTS load_demo_data;
