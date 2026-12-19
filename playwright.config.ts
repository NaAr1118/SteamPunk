import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// Claude Code cloud sessions ship a preinstalled Chromium here; CI installs its own.
const cloudChromium = '/opt/pw-browsers/chromium';
const executablePath = !process.env.CI && existsSync(cloudChromium) ? cloudChromium : undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          executablePath,
          // Software WebGL so the game renders on GPU-less cloud machines.
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
      },
    },
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
