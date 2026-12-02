import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.PORT || 3100;

export default defineConfig({
  testDir: './tests',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `node scripts/dev-server.js`,
    env: { PORT: String(PORT), KUNDO_DATA_DIR: '.data-test', KUNDO_DELETE_PASSWORD: 'tajne' },
    port: Number(PORT),
    reuseExistingServer: false,
    timeout: 20000,
  },
});
