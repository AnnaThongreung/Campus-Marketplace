const mysql = require('mysql2/promise');

const common = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
};

const appPool = mysql.createPool({
  ...common,
  user: process.env.DB_USER || process.env.DB_APP_USER,
  password: process.env.DB_PASSWORD || process.env.DB_APP_PASSWORD,
});

const adminPool = mysql.createPool({
  ...common,
  user: process.env.DB_USER || process.env.DB_ADMIN_USER,
  password: process.env.DB_PASSWORD || process.env.DB_ADMIN_PASSWORD,
});

const devPool = mysql.createPool({
  ...common,
  user: process.env.DB_USER || process.env.DB_DEV_USER,
  password: process.env.DB_PASSWORD || process.env.DB_DEV_PASSWORD,
});

module.exports = { appPool, adminPool, devPool };
