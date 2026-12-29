#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const entryFile = path.join(__dirname, 'benchmark-models.ts');
const esbuildBin = path.join(rootDir, 'node_modules', '.bin', 'esbuild');
const outFile = path.join(os.tmpdir(), `kaiser-benchmark-${process.pid}.mjs`);

try {
  execFileSync(
    esbuildBin,
    [
      entryFile,
      '--bundle',
      '--platform=node',
      '--format=esm',
      '--target=node20',
      '--log-level=warning',
      `--outfile=${outFile}`,
    ],
    { cwd: rootDir, stdio: 'inherit' }
  );

  execFileSync(process.execPath, [outFile, ...process.argv.slice(2)], {
    cwd: rootDir,
    stdio: 'inherit',
  });
} catch (err) {
  process.exit(err && typeof err.status === 'number' ? err.status : 1);
} finally {
  try {
    fs.unlinkSync(outFile);
  } catch {
    // ignore cleanup error
  }
}
