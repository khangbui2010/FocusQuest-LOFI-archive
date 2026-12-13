#!/usr/bin/env node
// Gộp docs/meta/<id>.json  ->  docs/tracks.json + docs/LICENSES.md
// Chạy từ thư mục gốc repo:  node scripts/build-catalog.mjs
// Tùy chọn: --skip-file-check  (chỉ dùng khi xem thử trên máy không có file mp3)
//
// Script này KHÔNG có phụ thuộc ngoài. Nếu dữ liệu sai, nó in lỗi và thoát với
// mã 1 (workflow thất bại, không commit gì).

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';

// Phải khớp với danh sách giấy phép mà extension chấp nhận.
export const ALLOWED_LICENSES = new Set([
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-3.0',
  'CC-BY-SA-3.0',
  'CC-BY-SA-4.0',
]);
export const MAX_TRACKS = 200;
export const ALLOWED_KEYS = new Set([
  'id',
  'title',
  'artist',
  'album',
  'durationSec',
  'file',
  'license',
  'licenseUrl',
  'sourceUrl',
  'modified',
  'order',
  'attribution',
  'sha256',
]);

function isHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function nonEmptyString(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function writeFileAtomic(targetPath, content) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
  try {
    writeFileSync(tmpPath, content, 'utf8');
    renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      /* ignore cleanup error */
    }
    throw err;
  }
}

export function buildCatalog(options = {}) {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const metaDir = options.metaDir ? resolve(options.metaDir) : join(rootDir, 'docs', 'meta');
  const tracksDir = options.tracksDir ? resolve(options.tracksDir) : join(rootDir, 'docs', 'tracks');
  const outJson = options.outJson ? resolve(options.outJson) : join(rootDir, 'docs', 'tracks.json');
  const outMd = options.outMd ? resolve(options.outMd) : join(rootDir, 'docs', 'LICENSES.md');
  const skipFileCheck = Boolean(options.skipFileCheck);
  const quiet = Boolean(options.quiet);

  const errors = [];
  const warnings = [];
  const err = (file, msg) => errors.push(`${file}: ${msg}`);

  if (!existsSync(metaDir)) {
    const msg = `Không thấy thư mục ${metaDir}`;
    if (!quiet) console.error(msg);
    const error = new Error(msg);
    error.errors = [msg];
    throw error;
  }

  const metaFiles = readdirSync(metaDir).filter((f) => f.endsWith('.json')).sort();
  const tracks = [];
  const seenIds = new Set();
  const seenFiles = new Set();

  for (const name of metaFiles) {
    const filePath = join(metaDir, name);
    let meta;
    try {
      meta = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (e) {
      err(filePath, `JSON không hợp lệ (${e.message})`);
      continue;
    }
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
      err(filePath, 'nội dung phải là một object');
      continue;
    }

    for (const key of Object.keys(meta)) {
      if (!ALLOWED_KEYS.has(key)) err(filePath, `trường lạ "${key}" (sai chính tả?)`);
    }

    const expectedId = name.replace(/\.json$/, '');
    if (typeof meta.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(meta.id)) {
      err(filePath, 'id phải khớp ^[a-z0-9-]{1,80}$');
    } else if (meta.id !== expectedId) {
      err(filePath, `id "${meta.id}" phải trùng tên file (${expectedId}.json)`);
    }
    if (seenIds.has(meta.id)) err(filePath, `id trùng: ${meta.id}`);
    seenIds.add(meta.id);

    if (!nonEmptyString(meta.title, 200)) err(filePath, 'thiếu hoặc sai title');
    if (!nonEmptyString(meta.artist, 200)) err(filePath, 'thiếu hoặc sai artist');
    if (meta.album !== undefined && (typeof meta.album !== 'string' || meta.album.length > 200)) {
      err(filePath, 'album phải là chuỗi ≤ 200 ký tự');
    }
    if (!Number.isInteger(meta.durationSec) || meta.durationSec < 0 || meta.durationSec > 86400) {
      err(filePath, 'durationSec phải là số nguyên từ 0 đến 86400');
    }
    if (
      typeof meta.file !== 'string' ||
      meta.file.length > 200 ||
      !/^[A-Za-z0-9._-]+\.(mp3|ogg|m4a)$/.test(meta.file) ||
      meta.file.includes('..')
    ) {
      err(filePath, 'file chỉ gồm chữ/số/._-, ≤ 200 ký tự và đuôi .mp3/.ogg/.m4a, không chứa ".."');
    } else {
      if (seenFiles.has(meta.file)) err(filePath, `file trùng: ${meta.file}`);
      seenFiles.add(meta.file);
      if (!skipFileCheck && !existsSync(join(tracksDir, meta.file))) {
        err(filePath, `không thấy ${tracksDir}/${meta.file}`);
      }
    }
    if (!ALLOWED_LICENSES.has(meta.license)) {
      err(filePath, `license phải là một trong: ${[...ALLOWED_LICENSES].join(', ')}`);
    }
    if (!isHttpsUrl(meta.licenseUrl)) err(filePath, 'licenseUrl phải là URL https');
    if (!isHttpsUrl(meta.sourceUrl)) err(filePath, 'sourceUrl phải là URL https');
    if (typeof meta.modified !== 'boolean') err(filePath, 'modified phải là true hoặc false');
    if (meta.order !== undefined && !Number.isInteger(meta.order)) err(filePath, 'order phải là số nguyên');
    if (
      meta.attribution !== undefined &&
      (typeof meta.attribution !== 'string' || meta.attribution.length > 1000)
    ) {
      err(filePath, 'attribution phải là chuỗi ≤ 1000 ký tự');
    }
    if (
      meta.sha256 !== undefined &&
      (typeof meta.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.sha256))
    ) {
      err(filePath, 'sha256 phải là chuỗi hex 64 ký tự viết thường');
    }

    tracks.push(meta);
  }

  if (tracks.length > MAX_TRACKS) errors.push(`Quá ${MAX_TRACKS} bài`);

  // Cảnh báo (không làm thất bại): file mp3 không có meta tương ứng.
  if (!skipFileCheck && existsSync(tracksDir)) {
    for (const f of readdirSync(tracksDir)) {
      if (/\.(mp3|ogg|m4a)$/.test(f) && !seenFiles.has(f)) {
        warnings.push(`${tracksDir}/${f} chưa có file meta nên sẽ KHÔNG xuất hiện trong extension`);
      }
    }
  }

  if (!quiet) {
    for (const w of warnings) console.warn(`CẢNH BÁO: ${w}`);
  }
  if (errors.length > 0) {
    if (!quiet) {
      console.error(`\n${errors.length} lỗi:`);
      for (const e of errors) console.error(` - ${e}`);
    }
    const error = new Error(`Catalog validation failed (${errors.length} errors)`);
    error.errors = errors;
    error.warnings = warnings;
    throw error;
  }

  tracks.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.id.localeCompare(b.id));

  const outTracks = tracks.map((t) => {
    const entry = {
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album ?? '',
      durationSec: t.durationSec,
      file: t.file,
      license: t.license,
      licenseUrl: t.licenseUrl,
      sourceUrl: t.sourceUrl,
      modified: t.modified,
    };
    if (typeof t.attribution === 'string' && t.attribution.trim().length > 0) {
      entry.attribution = t.attribution;
    }
    return entry;
  });

  // Giữ nguyên updatedAt nếu danh sách bài không đổi (tránh commit thừa).
  let updatedAt = new Date().toISOString().slice(0, 10);
  if (existsSync(outJson)) {
    try {
      const old = JSON.parse(readFileSync(outJson, 'utf8'));
      if (JSON.stringify(old.tracks) === JSON.stringify(outTracks) && typeof old.updatedAt === 'string') {
        updatedAt = old.updatedAt;
      }
    } catch {
      /* file cũ hỏng thì ghi đè */
    }
  }
  const catalogObject = { schemaVersion: 1, updatedAt, tracks: outTracks };
  writeFileAtomic(outJson, JSON.stringify(catalogObject, null, 2) + '\n');

  // LICENSES.md
  const lines = [];
  lines.push('# Music licenses / Giấy phép và ghi công nhạc');
  lines.push('');
  lines.push('> File này được TẠO TỰ ĐỘNG từ `docs/meta/*.json`. Đừng sửa tay.');
  lines.push('');

  const byArtist = new Map();
  for (const t of tracks) {
    if (!byArtist.has(t.artist)) byArtist.set(t.artist, []);
    byArtist.get(t.artist).push(t);
  }
  for (const [artist, list] of byArtist) {
    lines.push(`## ${artist}`);
    lines.push('');
    const attributions = [...new Set(list.map((t) => t.attribution).filter(Boolean))];
    for (const a of attributions) {
      lines.push(`> ${a.replace(/\s*\n\s*/g, ' ')}`);
      lines.push('');
    }
    lines.push('| Title | Album | License | Source | File | Modified |');
    lines.push('|---|---|---|---|---|---|');
    const cell = (s) => String(s).replace(/\|/g, '\\|');
    for (const t of list) {
      lines.push(
        `| ${cell(t.title)} | ${cell(t.album ?? '')} | [${t.license}](${t.licenseUrl}) | [link](${t.sourceUrl}) | \`${t.file}\` | ${t.modified ? 'Yes' : 'No'} |`,
      );
    }
    lines.push('');
  }
  writeFileAtomic(outMd, lines.join('\n'));

  if (!quiet) {
    console.log(`OK: ${tracks.length} bài -> ${outJson}, ${outMd}`);
  }

  return {
    catalog: catalogObject,
    warnings,
    outJson,
    outMd,
  };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url));

if (isDirectRun) {
  const skipFileCheck = process.argv.includes('--skip-file-check');
  try {
    buildCatalog({ skipFileCheck });
  } catch {
    process.exit(1);
  }
}
