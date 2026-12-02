import { run } from '@tauri-apps/cli';
import { fileURLToPath } from 'node:url';

process.env.TAURI_FRONTEND_PATH = fileURLToPath(new URL('.', import.meta.url));
process.env.TAURI_APP_PATH = fileURLToPath(new URL('../backend/', import.meta.url));

try {
  await run(process.argv.slice(2), 'npm run tauri');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
