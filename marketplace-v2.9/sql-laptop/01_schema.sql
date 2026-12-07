DROP DATABASE IF EXISTS campus_marketplace;
CREATE DATABASE campus_marketplace
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE campus_marketplace;

CREATE TABLE users (
  user_id        INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(100) NOT NULL,
  phone          VARCHAR(20)  NOT NULL,              
  address        VARCHAR(300) NOT NULL,             
  password_hash  VARCHAR(255) NOT NULL,           
  role           VARCHAR(20)  NOT NULL DEFAULT 'USER',
  account_status VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE', 
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  password_changed_at DATETIME(3) NULL,                
  CONSTRAINT uq_users_email UNIQUE (email),
  CONSTRAINT ck_users_phone CHECK (phone REGEXP '^[+]?[0-9]{9,15}$'),
  CONSTRAINT ck_users_role   CHECK (role IN ('USER','ADMIN','DEVELOPER')),
  CONSTRAINT ck_users_status CHECK (account_status IN ('ACTIVE','SUSPENDED'))
) ENGINE=InnoDB;

CREATE TABLE categories (
  category_id   INT AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(50) NOT NULL,
  CONSTRAINT uq_categories_name UNIQUE (category_name)
) ENGINE=InnoDB;

CREATE TABLE products (
  product_id       INT AUTO_INCREMENT PRIMARY KEY,
  seller_id        INT           NOT NULL,
  product_name     VARCHAR(100)  NOT NULL,
  description      TEXT          NOT NULL,
  price            DECIMAL(10,2) NOT NULL,
  condition_status VARCHAR(20)   NOT NULL,
  other_category   VARCHAR(50)   NULL,                       
  status           VARCHAR(20)   NOT NULL DEFAULT 'AVAILABLE',
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_products_seller FOREIGN KEY (seller_id) REFERENCES users(user_id),
  CONSTRAINT ck_products_price  CHECK (price >= 0),
  CONSTRAINT ck_products_cond   CHECK (condition_status IN ('NEW','LIKE_NEW','GOOD','FAIR')),
  CONSTRAINT ck_products_status CHECK (status IN ('AVAILABLE','SOLD','ARCHIVED','REMOVED')),
  INDEX idx_products_seller (seller_id),
  INDEX idx_products_status_created (status, created_at),
  FULLTEXT INDEX ft_products_search (product_name, description)
) ENGINE=InnoDB;

CREATE TABLE product_categories (
  product_id  INT NOT NULL,
  category_id INT NOT NULL,
  PRIMARY KEY (product_id, category_id),
  CONSTRAINT fk_pc_product  FOREIGN KEY (product_id)  REFERENCES products(product_id)   ON DELETE CASCADE,
  CONSTRAINT fk_pc_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE product_images (
  image_id    INT AUTO_INCREMENT PRIMARY KEY,
  product_id  INT          NOT NULL,
  image_url   VARCHAR(255) NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0,      
  CONSTRAINT fk_img_product FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE,
  INDEX idx_img_product (product_id)
) ENGINE=InnoDB;

CREATE TABLE orders (
  order_id       INT AUTO_INCREMENT PRIMARY KEY,
  buyer_id       INT           NOT NULL,
  product_id     INT           NOT NULL,
  order_status   VARCHAR(20)   NOT NULL DEFAULT 'PENDING',
  price_at_order DECIMAL(10,2) NOT NULL DEFAULT 0,    
  ordered_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payment_status VARCHAR(20)   NOT NULL DEFAULT 'UNPAID',   
  payment_method VARCHAR(20)   NULL,                       
  paid_at        DATETIME      NULL,
  completed_at   DATETIME      NULL,                      
  fulfillment_method VARCHAR(10) NOT NULL DEFAULT 'PICKUP', 
  delivery_address   VARCHAR(300) NULL,                     
  buyer_phone        VARCHAR(20)  NULL,                     
  CONSTRAINT fk_orders_buyer   FOREIGN KEY (buyer_id)   REFERENCES users(user_id),
  CONSTRAINT fk_orders_product FOREIGN KEY (product_id) REFERENCES products(product_id),
  CONSTRAINT ck_orders_status  CHECK (order_status IN ('PENDING','COMPLETED','CANCELLED')),
  CONSTRAINT ck_orders_pay     CHECK (payment_status IN ('UNPAID','PAID','REFUNDED')),
  CONSTRAINT ck_orders_method  CHECK (payment_method IS NULL OR payment_method IN ('PROMPTPAY','CARD')),
  CONSTRAINT ck_orders_fulfil  CHECK (fulfillment_method IN ('PICKUP','DELIVERY')),
  CONSTRAINT ck_orders_addr    CHECK (fulfillment_method = 'PICKUP' OR (delivery_address IS NOT NULL AND CHAR_LENGTH(TRIM(delivery_address)) >= 10)),
  INDEX idx_orders_buyer (buyer_id),
  INDEX idx_orders_product_status (product_id, order_status)
) ENGINE=InnoDB;

CREATE TABLE reviews (
  review_id  INT AUTO_INCREMENT PRIMARY KEY,
  buyer_id   INT      NOT NULL,
  product_id INT      NOT NULL,
  rating     INT      NOT NULL,
  comment    TEXT     NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reviews_buyer   FOREIGN KEY (buyer_id)   REFERENCES users(user_id),
  CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products(product_id),
  CONSTRAINT ck_reviews_rating  CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT uq_reviews_once    UNIQUE (buyer_id, product_id)  
) ENGINE=InnoDB;

CREATE TABLE reports (
  report_id     INT AUTO_INCREMENT PRIMARY KEY,
  reporter_id   INT          NOT NULL,
  product_id    INT          NOT NULL,
  reason        VARCHAR(255) NOT NULL,
  report_status VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users(user_id),
  CONSTRAINT fk_reports_product  FOREIGN KEY (product_id)  REFERENCES products(product_id) ON DELETE CASCADE,
  CONSTRAINT ck_reports_status   CHECK (report_status IN ('PENDING','RESOLVED','DISMISSED')),
  CONSTRAINT uq_reports_once     UNIQUE (reporter_id, product_id),
  INDEX idx_reports_status (report_status)
) ENGINE=InnoDB;

CREATE TABLE saved_items (
  user_id    INT      NOT NULL,
  product_id INT      NOT NULL,
  saved_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  CONSTRAINT fk_saved_user    FOREIGN KEY (user_id)    REFERENCES users(user_id)       ON DELETE CASCADE,
  CONSTRAINT fk_saved_product FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE
) ENGINE=InnoDB;


CREATE TABLE cart_items (
  user_id    INT      NOT NULL,
  product_id INT      NOT NULL,
  added_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  CONSTRAINT fk_cart_user    FOREIGN KEY (user_id)    REFERENCES users(user_id)       ON DELETE CASCADE,
  CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE password_resets (
  reset_id   INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT      NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pr_user  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT uq_pr_token UNIQUE (token_hash),
  INDEX idx_pr_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE payout_accounts (
  user_id        INT          PRIMARY KEY,
  bank_name      VARCHAR(60)  NOT NULL,
  account_holder VARCHAR(100) NOT NULL,
  account_last4  CHAR(4)      NOT NULL,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pa_user  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT ck_pa_last4 CHECK (account_last4 REGEXP '^[0-9]{4}$')
) ENGINE=InnoDB;

CREATE TABLE payout_change_requests (
  request_id     INT AUTO_INCREMENT PRIMARY KEY,
  user_id        INT          NOT NULL,
  bank_name      VARCHAR(60)  NOT NULL,
  account_holder VARCHAR(100) NOT NULL,
  account_last4  CHAR(4)      NOT NULL,
  request_status VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at     DATETIME     NULL,
  CONSTRAINT fk_pcr_user   FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT ck_pcr_status CHECK (request_status IN ('PENDING','APPROVED','REJECTED')),
  CONSTRAINT ck_pcr_last4  CHECK (account_last4 REGEXP '^[0-9]{4}$'),
  INDEX idx_pcr_status (request_status)
) ENGINE=InnoDB;

CREATE TABLE payouts (
  payout_id       INT AUTO_INCREMENT PRIMARY KEY,
  seller_id       INT           NOT NULL,
  payout_month    CHAR(7)       NOT NULL,           
  sales_count     INT           NOT NULL,
  gross           DECIMAL(12,2) NOT NULL,
  commission      DECIMAL(12,2) NOT NULL,
  net             DECIMAL(12,2) NOT NULL,
  commission_rate DECIMAL(5,4)  NOT NULL,
  paid_to         VARCHAR(200)  NULL,                    
  payout_status   VARCHAR(20)   NOT NULL DEFAULT 'PENDING',
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at         DATETIME      NULL,
  CONSTRAINT fk_payouts_seller FOREIGN KEY (seller_id) REFERENCES users(user_id),
  CONSTRAINT ck_payouts_month  CHECK (payout_month REGEXP '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ck_payouts_status CHECK (payout_status IN ('PENDING','PAID')),
  CONSTRAINT uq_payouts_month  UNIQUE (seller_id, payout_month)
) ENGINE=InnoDB;

CREATE VIEW v_seller_public AS
  SELECT user_id, name, created_at
  FROM users
  WHERE account_status = 'ACTIVE';

DELIMITER $$
CREATE TRIGGER trg_orders_bi
BEFORE INSERT ON orders
FOR EACH ROW
BEGIN
  DECLARE v_seller INT;
  DECLARE v_status VARCHAR(20);
  DECLARE v_price  DECIMAL(10,2);
  DECLARE v_phone  VARCHAR(20);

  SELECT seller_id, status, price INTO v_seller, v_status, v_price
  FROM products WHERE product_id = NEW.product_id FOR UPDATE;    

  IF v_status <> 'AVAILABLE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product is not available for ordering';
  END IF;
  IF v_seller = NEW.buyer_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'You cannot buy your own listing';
  END IF;

  SET NEW.price_at_order = v_price;
  SELECT phone INTO v_phone FROM users WHERE user_id = NEW.buyer_id;
  SET NEW.buyer_phone = v_phone;                       
END$$

CREATE TRIGGER trg_orders_au_mark_sold
AFTER UPDATE ON orders
FOR EACH ROW
BEGIN
  IF NEW.order_status = 'COMPLETED' AND OLD.order_status <> 'COMPLETED' THEN
    UPDATE products SET status = 'SOLD' WHERE product_id = NEW.product_id;
  END IF;
END$$

CREATE TRIGGER trg_orders_bu
BEFORE UPDATE ON orders
FOR EACH ROW
BEGIN
  IF NEW.order_status = 'COMPLETED' AND OLD.order_status <> 'COMPLETED' THEN
    IF NEW.payment_status <> 'PAID' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'The order must be paid before it can be completed';
    END IF;
    SET NEW.completed_at = NOW();
  END IF;
  IF NEW.order_status = 'CANCELLED' AND OLD.order_status <> 'CANCELLED' AND NEW.payment_status = 'PAID' THEN
    SET NEW.payment_status = 'REFUNDED';
  END IF;
END$$

CREATE TRIGGER trg_reviews_bi
BEFORE INSERT ON reviews
FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM orders
                 WHERE buyer_id = NEW.buyer_id
                   AND product_id = NEW.product_id
                   AND order_status = 'COMPLETED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'You can only review items you have bought';
  END IF;
END$$

CREATE PROCEDURE GetSellerSales(IN p_seller_id INT)
BEGIN
  SELECT p.product_id,
         p.product_name,
         p.price,
         p.status,
         COUNT(o.order_id)                  AS completed_sales,
         COALESCE(SUM(o.price_at_order), 0) AS revenue
  FROM products p
  LEFT JOIN orders o
         ON o.product_id = p.product_id AND o.order_status = 'COMPLETED'
  WHERE p.seller_id = p_seller_id
  GROUP BY p.product_id, p.product_name, p.price, p.status
  ORDER BY p.product_id;

  SELECT COUNT(o.order_id)                  AS total_completed_sales,
         COALESCE(SUM(o.price_at_order), 0) AS total_revenue
  FROM products p
  JOIN orders o
    ON o.product_id = p.product_id AND o.order_status = 'COMPLETED'
  WHERE p.seller_id = p_seller_id;
END$$

DELIMITER ;

CREATE ROLE IF NOT EXISTS 'mk_user', 'mk_admin', 'mk_developer';

GRANT SELECT ON campus_marketplace.users              TO 'mk_user';
GRANT SELECT ON campus_marketplace.v_seller_public    TO 'mk_user';
GRANT SELECT ON campus_marketplace.categories         TO 'mk_user';
GRANT SELECT ON campus_marketplace.products           TO 'mk_user';
GRANT SELECT ON campus_marketplace.product_categories TO 'mk_user';
GRANT SELECT ON campus_marketplace.product_images     TO 'mk_user';
GRANT SELECT ON campus_marketplace.orders             TO 'mk_user';
GRANT SELECT ON campus_marketplace.reviews            TO 'mk_user';
GRANT SELECT ON campus_marketplace.saved_items        TO 'mk_user';
GRANT SELECT, INSERT, DELETE ON campus_marketplace.cart_items TO 'mk_user';
GRANT SELECT, INSERT, UPDATE ON campus_marketplace.password_resets TO 'mk_user';
GRANT SELECT, INSERT ON campus_marketplace.payout_accounts TO 'mk_user';
GRANT SELECT, INSERT ON campus_marketplace.payout_change_requests TO 'mk_user';
GRANT SELECT ON campus_marketplace.payouts TO 'mk_user';
GRANT INSERT ON campus_marketplace.users              TO 'mk_user';  
GRANT UPDATE (name, phone, address, password_hash, password_changed_at) ON campus_marketplace.users TO 'mk_user'; 
GRANT INSERT, UPDATE, DELETE ON campus_marketplace.products TO 'mk_user'; 
GRANT INSERT, DELETE ON campus_marketplace.product_categories TO 'mk_user';
GRANT INSERT, UPDATE, DELETE ON campus_marketplace.product_images TO 'mk_user';
GRANT INSERT, UPDATE ON campus_marketplace.orders     TO 'mk_user';
GRANT INSERT ON campus_marketplace.reviews            TO 'mk_user';
GRANT INSERT ON campus_marketplace.reports            TO 'mk_user';
GRANT INSERT, DELETE ON campus_marketplace.saved_items TO 'mk_user';
GRANT EXECUTE ON PROCEDURE campus_marketplace.GetSellerSales TO 'mk_user';

GRANT SELECT, INSERT, UPDATE, DELETE ON campus_marketplace.* TO 'mk_admin';
GRANT EXECUTE ON PROCEDURE campus_marketplace.GetSellerSales TO 'mk_admin';

GRANT ALL PRIVILEGES ON campus_marketplace.* TO 'mk_developer';

