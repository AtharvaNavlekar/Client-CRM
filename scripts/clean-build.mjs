// Clean only fixed generated build paths; no glob expansion or user input.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
for (const name of ['dist','server.js']) {
  rmSync(fileURLToPath(new URL('../' + name, import.meta.url)), { recursive: true, force: true });
}
