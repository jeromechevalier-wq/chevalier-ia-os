// Parcours dans le navigateur (tests C et D), sur les émulateurs, format ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Ports : voir ports.js (TESTS_DECALAGE). Workers : TESTS_WORKERS (défaut : la moitié des cœurs, 3 au plus : 3 workers vont aussi vite que 4 sur le Mac de Jérôme et se gênent moins).
import os from 'node:os';
import { defineConfig } from '@playwright/test';
import { portsCourants, decalage, rangCourant } from './ports.js';

const ports = portsCourants();
const WORKERS = Number(process.env.TESTS_WORKERS) || Math.max(1, Math.min(3, Math.floor(os.cpus().length / 2)));

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.js/,
  globalSetup: './e2e/captures-locales.js', // hors GitHub, les captures suivies par git reviennent comme avant (la nouvelle version va dans captures-locales/)
  fullyParallel: false,
  workers: WORKERS,
  retries: process.env.CI ? 2 : 0, // sur GitHub : deux reprises (machine lente) (un scénario qui ne passe qu'à la 2e fois est signalé « flaky » dans le rapport)
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: `playwright-report/${rangCourant()}` }]] : [['list']],
  outputDir: `./test-results/${decalage()}-${rangCourant()}`, // un dossier par session et par série : deux suites (ou les deux séries de la nuit) ne s'effacent pas
  use: {
    baseURL: `http://localhost:${ports.serveur}`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    acceptDownloads: true,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node e2e/serveur.js',
    env: { PORT: String(ports.serveur) },
    url: `http://localhost:${ports.serveur}/index.html`,
    reuseExistingServer: false,
    timeout: 20_000,
  },
  projects: [
    { name: 'ordinateur', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    // Plus de projet « telephone » (décision du 01/12/2026) : les branches téléphone des specs (estTelephone, @sans-telephone) restent, inertes, à purger par module (.github/A-FAIRE.md).
  ],
});
