const { Pool } = require('pg');

const pool = new Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        user: process.env.DB_USER || 'postgres',
        host: process.env.DB_HOST || 'localhost',
        database: process.env.DB_NAME || 'group_project',
        password: process.env.DB_PASSWORD,
        port: Number(process.env.DB_PORT || 5432),
      },
);

pool.on('error', error => {
  console.error('PostgreSQL pool xatosi:', error);
});

module.exports = { pool };