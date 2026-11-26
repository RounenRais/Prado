import { defineConfig } from '@playwright/test';

// Headless Chromium with software WebGL (SwiftShader) and a fake webcam.
// Set FAKE_VIDEO=<path to .y4m/.mjpeg> to feed a recorded clip to getUserMedia.
const fakeVideo = process.env.FAKE_VIDEO ? [`--use-file-for-fake-video-capture=${process.env.FAKE_VIDEO}`] : [];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  // SwiftShader renders WebGL on the CPU: parallel workers starve each other.
  workers: 1,
  use: {
    baseURL: 'http://localhost:5173',
    // SwiftShader is fragment-bound: a modest viewport keeps headless frame times sane.
    viewport: { width: 960, height: 600 },
    launchOptions: {
      args: [
        '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
        '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeVideo,
      ],
    },
  },
  webServer: {
    command: 'npx vite --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
