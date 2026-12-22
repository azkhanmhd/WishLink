import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import esbuild from 'esbuild';

const publicDir = path.resolve('public');
const distDir = path.resolve('dist');
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wishlink-build-'));

fs.mkdirSync(distDir, { recursive: true });

function copyFileWithRetry(src, dest) {
  const maxAttempts = 8;
  for (let attempt = 1; ; attempt++) {
    try {
      fs.copyFileSync(src, dest);
      return;
    } catch (error) {
      if (attempt >= maxAttempts || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(100 * attempt, 800));
    }
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      copyFileWithRetry(srcPath, destPath);
    }
  }
}

// 1. Minify JS & CSS with esbuild
await esbuild.build({
  entryPoints: [
    path.join(publicDir, 'app.js'),
    path.join(publicDir, 'recipient.js'),
    path.join(publicDir, 'styles.css'),
  ],
  outdir: buildDir,
  minify: true,
  bundle: false,
});

// 2. Minify HTML pages (lightweight HTML whitespace compaction)
function minifyHtml(rawHtml) {
  return rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .trim();
}

const htmlPages = [
  'index.html',
  'home.html',
  'templates.html',
  'create.html',
  'contact.html',
];

for (const page of htmlPages) {
  const rawHtml = fs.readFileSync(path.join(publicDir, page), 'utf8');
  const minHtml = minifyHtml(rawHtml);
  fs.writeFileSync(path.join(buildDir, page), minHtml, 'utf8');
}

// 3. Copy static audio & og folders
for (const folder of ['audio', 'og']) {
  const srcFolder = path.join(publicDir, folder);
  if (fs.existsSync(srcFolder)) {
    copyDir(srcFolder, path.join(buildDir, folder));
  }
}

copyDir(buildDir, distDir);
fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

console.log('Built minified static assets into dist/');
