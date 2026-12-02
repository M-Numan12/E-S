const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000
      }
    : {
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || process.env.DB_PASS || 'Numan1206@',
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 5432,
        database: process.env.DB_NAME || 'erp_system',
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000
      }
);

pool.on('connect', (client) => {
  // Ensure every connection operates natively on Pakistan Time for date filters
  client.query("SET TIME ZONE 'Asia/Karachi'").catch(e => console.error("Timezone error", e));
  console.log('Connected to PostgreSQL Database.');
});

pool.on('error', (err) => {
  // Do NOT call process.exit() here: Neon serverless PostgreSQL closes idle connections
  // automatically after inactivity, and pg-pool recovers on the next query.
  console.error('Idle PostgreSQL client error (pool will reconnect automatically):', err.message);
});

module.exports = pool;
