// Asset viewer (M3 milestone H): `npm run assets:view`, serves assets/ as the public dir.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: fileURLToPath(new URL('../../assets', import.meta.url)),
  server: { port: 5190, open: !process.env.NO_OPEN },
});
