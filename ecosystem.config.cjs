module.exports = {
  apps: [
    {
      name: 'opencode-monitor',
      script: 'dist/server/server/index.js',
      interpreter: 'node',
      node_args: '--max-old-space-size=256',
      env: {
        DEPLOY_MODE: 'vps',
        HOST: '127.0.0.1',
        PORT: 4090
      }
    }
  ]
};
