CREATE USER IF NOT EXISTS 'mk_app'@'localhost'   IDENTIFIED BY 'IBLjsQp7wj49q6xaU_ry8vJl';
CREATE USER IF NOT EXISTS 'mk_admin_app'@'localhost' IDENTIFIED BY 'cH4kcoHpKUp6h2ESwD96v-BX';
CREATE USER IF NOT EXISTS 'mk_dev'@'localhost'   IDENTIFIED BY 'R0fPp62YoegQiUOykQMEesdo';

GRANT 'mk_user'      TO 'mk_app'@'localhost';
GRANT 'mk_admin'     TO 'mk_admin_app'@'localhost';
GRANT 'mk_developer' TO 'mk_dev'@'localhost';

SET DEFAULT ROLE 'mk_user'      TO 'mk_app'@'localhost';
SET DEFAULT ROLE 'mk_admin'     TO 'mk_admin_app'@'localhost';
SET DEFAULT ROLE 'mk_developer' TO 'mk_dev'@'localhost';
