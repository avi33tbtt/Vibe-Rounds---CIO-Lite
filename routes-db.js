'use strict';
// Database routes. Taken from VibeRounds-Clinical-Analytics-App (server.js).
function register(app, pool) {
  app.get('/api/db-info', async (req, res) => {
    try {
      const version = await pool.query('SELECT version()');
      const db = await pool.query('SELECT current_database() AS db, current_user AS user, inet_server_addr() AS host, inet_server_port() AS port');
      const tables = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name");
      res.json({
        success: true,
        database: {
          version: version.rows[0].version,
          name: db.rows[0].db,
          user: db.rows[0].user,
          host: db.rows[0].host,
          port: parseInt(db.rows[0].port, 10),
          tables: tables.rows.map(r => r.table_name)
        },
        connectionPool: { idleCount: pool.idleCount, waitingCount: pool.waitingCount, totalCount: pool.totalCount }
      });
    } catch (err) {
      console.error('Database info error:', err.message || err.code);
      res.status(500).json({ success: false, error: 'Failed to get database info', details: err.message });
    }
  });
}

module.exports = { register };
