require('dotenv').config();
const app = require('./app');
const { appPool, adminPool } = require('./config/db');

const port = Number(process.env.PORT || 3000);

async function start() {
  await appPool.query('SELECT 1');
  await adminPool.query('SELECT 1');
  app.listen(port, '0.0.0.0', () => console.log(`Campus Marketplace listening on port ${port}`));
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
