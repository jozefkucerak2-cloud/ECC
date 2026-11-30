'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const entry = path.join(__dirname, 'engine-entry.js');
const out = path.join(root, 'desk', 'engine.js');

const args = [
  entry,
  '--bundle',
  '--platform=browser',
  '--format=iife',
  '--global-name=EliteEngine',
  '--outfile=' + out,
  '--log-level=warning',
];

const run = spawnSync('npx', ['--yes', 'esbuild@0.25.0', ...args], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

if (run.status !== 0) {
  process.exit(run.status == null ? 1 : run.status);
}

if (!fs.existsSync(out)) {
  process.stderr.write('build-engine: missing output ' + out + '\n');
  process.exit(1);
}

const size = fs.statSync(out).size;
process.stdout.write('built ' + out + ' (' + Math.round(size / 1024) + ' KiB)\n');