/**
 * PM2 for the Bardoli Pharma API. The web panel is static files; nginx serves those.
 *
 *   pm2 start deploy/ecosystem.config.cjs
 *
 * It joins the pm2 that already runs nx-mot-backend, pratishtha-rent-api and lcq-api on
 * this box, as root, rather than starting a second daemon under another user. See the note
 * at the top of release.sh for why, and what it costs.
 */
module.exports = {
  apps: [
    {
      name: 'pharma-api',
      script: 'dist/index.js',

      /**
       * `cwd` is apps/api because the API reads its environment with dotenv, which looks
       * for `.env` next to wherever the process started. `release.sh` links that path at
       * /etc/pharma/api.env, so the secrets stay outside the repo.
       */
      cwd: '/srv/pharma/app/apps/api',

      /**
       * One instance, fork mode, and this is NOT a performance choice.
       *
       * The WhatsApp outbox worker runs inside the API process on a twenty second timer.
       * Two instances would be two workers reading the same PENDING rows, and the same
       * doctor would be messaged twice. If this app ever needs more than one process, the
       * worker has to come out of it first.
       */
      instances: 1,
      exec_mode: 'fork',

      env: { NODE_ENV: 'production' },

      // A leak would otherwise take the box down with it, and the box carries twenty
      // sites. This app holds no large buffers, so the ceiling is modest.
      max_memory_restart: '400M',

      // Crash looping on a bad release should stop, not hammer Postgres all night.
      min_uptime: '20s',
      max_restarts: 10,
      restart_delay: 2000,

      merge_logs: true,
      time: true,
      out_file: '/var/log/pharma/api.out.log',
      error_file: '/var/log/pharma/api.err.log',
    },
  ],
};
