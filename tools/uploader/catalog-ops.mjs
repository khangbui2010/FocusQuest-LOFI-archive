import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { parseBuffer } from 'music-metadata';
import { MAX_TRACKS, buildCatalog } from '../../scripts/build-catalog.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
export const DEFAULT_PAGES_BASE_URL = 'https://khangbui2010.github.io/FocusQuest-LOFI-archive/';
export { MAX_TRACKS };

export const LICENSE_MAP = Object.freeze({
  'CC0-1.0': {
    code: 'CC0-1.0',
    name: 'CC0 1.0 Universal',
    url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    requiresAttribution: false,
  },
  'CC-BY-4.0': {
    code: 'CC-BY-4.0',
    name: 'CC BY 4.0',
    url: 'https://creativecommons.org/licenses/by/4.0/',
    requiresAttribution: true,
  },
  'CC-BY-3.0': {
    code: 'CC-BY-3.0',
    name: 'CC BY 3.0',
    url: 'https://creativecommons.org/licenses/by/3.0/',
    requiresAttribution: true,
  },
  'CC-BY-SA-3.0': {
    code: 'CC-BY-SA-3.0',
    name: 'CC BY-SA 3.0',
    url: 'https://creativecommons.org/licenses/by-sa/3.0/',
    requiresAttribution: true,
  },
  'CC-BY-SA-4.0': {
    code: 'CC-BY-SA-4.0',
    name: 'CC BY-SA 4.0',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    requiresAttribution: true,
  },
});

export function createDefaultGitRunner(rootDir) {
  const cwd = resolve(rootDir);
  return async (args, opts = {}) => {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: opts.timeoutMs || 15000,
    });
    return { stdout: stdout ?? '', stderr: stderr ?? '' };
  };
}

export function getRepoPaths(rootDir) {
  const resolvedRoot = resolve(rootDir);
  return {
    rootDir: resolvedRoot,
    docsDir: join(resolvedRoot, 'docs'),
    metaDir: join(resolvedRoot, 'docs', 'meta'),
    tracksDir: join(resolvedRoot, 'docs', 'tracks'),
    tracksJsonPath: join(resolvedRoot, 'docs', 'tracks.json'),
    licensesMdPath: join(resolvedRoot, 'docs', 'LICENSES.md'),
  };
}

export function buildPagesAudioUrl(fileName, pagesBaseUrl = DEFAULT_PAGES_BASE_URL) {
  const base = String(pagesBaseUrl || DEFAULT_PAGES_BASE_URL).replace(/\/+$/, '');
  return `${base}/tracks/${encodeURIComponent(String(fileName || ''))}`;
}

export function assertSafeChildPath(baseDir, fileName) {
  if (typeof fileName !== 'string' || fileName.length === 0) {
    throw new Error('Tên tệp không hợp lệ (rỗng)');
  }
  if (
    fileName.includes('\0') ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..') ||
    fileName.includes(':')
  ) {
    throw new Error(`Tên tệp không an toàn: ${fileName}`);
  }
  const baseResolved = resolve(baseDir);
  const targetResolved = resolve(baseResolved, fileName);
  if (!targetResolved.startsWith(baseResolved + sep) || dirname(targetResolved) !== baseResolved) {
    throw new Error(`Đường dẫn vượt ngoài thư mục cho phép: ${fileName}`);
  }
  return targetResolved;
}

export function isValidCleanMp3Filename(fileName) {
  if (typeof fileName !== 'string' || fileName.length === 0 || fileName.length > 200) {
    return false;
  }
  if (
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..') ||
    fileName.includes(':') ||
    fileName.includes('\0')
  ) {
    return false;
  }
  return /^[A-Za-z0-9._-]+\.mp3$/.test(fileName);
}

export function isValidHttpsUrl(value, maxLen = 500) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function slugify(input, maxLen = 80) {
  const raw = String(input ?? '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  let sliced = raw.slice(0, maxLen).replace(/-+$/g, '');
  if (!sliced) sliced = 'track';
  return sliced;
}

export function generateUniqueId(artist, title, existingIds = new Set()) {
  const base = slugify(`${artist ?? ''} ${title ?? ''}`, 74);
  if (!existingIds.has(base)) return base;
  let counter = 2;
  while (existingIds.has(`${base}-${counter}`)) {
    counter += 1;
  }
  const candidate = `${base}-${counter}`;
  return candidate.slice(0, 80);
}

export function generateTargetFilename(artist, title, hash8) {
  if (typeof hash8 !== 'string' || !/^[a-f0-9]{8}$/.test(hash8)) {
    throw new Error('hash8 không hợp lệ');
  }
  const base = slugify(`${artist ?? ''} ${title ?? ''}`, 180);
  const filename = `${base}_${hash8}.mp3`;
  if (!isValidCleanMp3Filename(filename)) {
    throw new Error('Tên tệp sinh ra không đạt chuẩn');
  }
  return filename;
}

export function extractHash8FromFilename(fileName) {
  if (typeof fileName !== 'string') return null;
  const m = fileName.match(/_([a-f0-9]{8})\.mp3$/i);
  return m ? m[1].toLowerCase() : null;
}

export function buildAttributionSuggestion({ title, artist, license, sourceUrl }) {
  const info = LICENSE_MAP[license];
  const t = String(title ?? '').trim();
  const a = String(artist ?? '').trim();
  const s = String(sourceUrl ?? '').trim();
  if (!info) return '';
  return `"${t}" by ${a}, licensed under ${info.name} (${info.url}). Source: ${s}`;
}

export function hasValidMp3MagicAndFrame(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;

  let scanStart = 0;
  if (
    buffer.length >= 10 &&
    buffer[0] === 0x49 &&
    buffer[1] === 0x44 &&
    buffer[2] === 0x33
  ) {
    if (
      buffer[3] === 0xff ||
      buffer[4] === 0xff ||
      (buffer[6] & 0x80) !== 0 ||
      (buffer[7] & 0x80) !== 0 ||
      (buffer[8] & 0x80) !== 0 ||
      (buffer[9] & 0x80) !== 0
    ) {
      return false;
    }
    const tagSize =
      ((buffer[6] & 0x7f) << 21) |
      ((buffer[7] & 0x7f) << 14) |
      ((buffer[8] & 0x7f) << 7) |
      (buffer[9] & 0x7f);
    const hasFooter = (buffer[5] & 0x10) !== 0;
    scanStart = 10 + tagSize + (hasFooter ? 10 : 0);
    if (scanStart >= buffer.length - 3) {
      return false;
    }
  }

  const scanEnd = Math.min(buffer.length - 4, scanStart + 16384);
  for (let i = scanStart; i <= scanEnd; i += 1) {
    const b0 = buffer[i];
    const b1 = buffer[i + 1];
    const b2 = buffer[i + 2];
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0) {
      const versionBits = (b1 >> 3) & 0x03;
      const layerBits = (b1 >> 1) & 0x03;
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const sampleRateIdx = (b2 >> 2) & 0x03;
      if (
        versionBits !== 1 &&
        layerBits === 1 &&
        bitrateIdx >= 1 &&
        bitrateIdx <= 14 &&
        sampleRateIdx !== 3
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function validateMp3Buffer(
  buffer,
  originalName = '',
  maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES,
) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Tệp tải lên rỗng.');
  }
  if (buffer.length > maxUploadBytes) {
    const maxMb = Math.round((maxUploadBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`Tệp vượt quá giới hạn ${maxMb} MB.`);
  }
  if (originalName && !/\.mp3$/i.test(String(originalName).trim())) {
    throw new Error('Chỉ chấp nhận tệp có phần mở rộng .mp3.');
  }
  if (!hasValidMp3MagicAndFrame(buffer)) {
    throw new Error('Tệp không có chữ ký/khung MP3 hợp lệ.');
  }

  let metadata;
  try {
    metadata = await parseBuffer(buffer, { mimeType: 'audio/mpeg' });
  } catch (err) {
    throw new Error(`Không thể đọc cấu trúc MP3: ${err.message}`);
  }

  const container = String(metadata?.format?.container || '');
  const codec = String(metadata?.format?.codec || '');
  if (container !== 'MPEG' && !codec.startsWith('MPEG')) {
    throw new Error(
      `Định dạng không phải MP3 hợp lệ (phát hiện: ${container || codec || 'không xác định'}).`,
    );
  }

  return metadata;
}

function extractHttpsUrlsFromText(text) {
  if (typeof text !== 'string') return [];
  const matches = text.match(/https:\/\/[^\s"'<>)\]]+/g) || [];
  return matches.filter((u) => isValidHttpsUrl(u, 500));
}

function extractSourceHints(metadata) {
  const hints = [];
  const seen = new Set();
  const pushUrl = (url, label) => {
    const clean = String(url ?? '').trim();
    if (!seen.has(clean) && isValidHttpsUrl(clean, 500)) {
      seen.add(clean);
      hints.push({ url: clean, label });
    }
  };

  if (metadata?.native) {
    for (const tags of Object.values(metadata.native)) {
      if (!Array.isArray(tags)) continue;
      for (const tag of tags) {
        const id = String(tag?.id || '').toUpperCase();
        if (!['WOAS', 'WOAF', 'WCOP', 'WOAR', 'WXXX', 'TCOP', 'COMM'].includes(id)) {
          continue;
        }
        const val = tag?.value;
        if (typeof val === 'string') {
          for (const url of extractHttpsUrlsFromText(val)) pushUrl(url, id);
        } else if (val && typeof val === 'object') {
          if (typeof val.url === 'string') {
            for (const url of extractHttpsUrlsFromText(val.url)) pushUrl(url, id);
          }
          if (typeof val.text === 'string') {
            for (const url of extractHttpsUrlsFromText(val.text)) pushUrl(url, id);
          }
        }
      }
    }
  }

  if (typeof metadata?.common?.copyright === 'string') {
    for (const url of extractHttpsUrlsFromText(metadata.common.copyright)) {
      pushUrl(url, 'TCOP');
    }
  }
  if (Array.isArray(metadata?.common?.comment)) {
    for (const c of metadata.common.comment) {
      const txt = typeof c === 'string' ? c : c?.text;
      if (typeof txt === 'string') {
        for (const url of extractHttpsUrlsFromText(txt)) pushUrl(url, 'COMM');
      }
    }
  }

  return hints;
}

export function readExistingState(rootDir, options = {}) {
  const { metaDir, tracksDir, tracksJsonPath } = getRepoPaths(rootDir);
  const pagesBaseUrl = options.pagesBaseUrl || DEFAULT_PAGES_BASE_URL;

  const existingMeta = [];
  if (existsSync(metaDir)) {
    for (const name of readdirSync(metaDir).filter((f) => f.endsWith('.json')).sort()) {
      const p = join(metaDir, name);
      try {
        const parsed = JSON.parse(readFileSync(p, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existingMeta.push(parsed);
        }
      } catch {
        /* ignore malformed unrelated file here; buildCatalog catches it */
      }
    }
  }

  let catalog = { schemaVersion: 1, updatedAt: '', tracks: [] };
  if (existsSync(tracksJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(tracksJsonPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        catalog = {
          schemaVersion: parsed.schemaVersion ?? 1,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
          tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
        };
      }
    } catch {
      /* fallback to empty */
    }
  }

  const metaById = new Map(existingMeta.map((m) => [m.id, m]));
  const seenIds = new Set();
  const mergedTracks = [];

  for (const t of catalog.tracks) {
    seenIds.add(t.id);
    const meta = metaById.get(t.id);
    const file = t.file || meta?.file || '';
    let localExists = false;
    if (file && isValidCleanMp3Filename(file) && existsSync(tracksDir)) {
      localExists = existsSync(assertSafeChildPath(tracksDir, file));
    }
    mergedTracks.push({
      ...t,
      ...(meta?.sha256 ? { sha256: meta.sha256 } : {}),
      localExists,
      pagesAudioUrl: file ? buildPagesAudioUrl(file, pagesBaseUrl) : '',
    });
  }

  for (const meta of existingMeta) {
    if (seenIds.has(meta.id)) continue;
    const file = meta.file || '';
    let localExists = false;
    if (file && isValidCleanMp3Filename(file) && existsSync(tracksDir)) {
      localExists = existsSync(assertSafeChildPath(tracksDir, file));
    }
    mergedTracks.push({
      id: meta.id,
      title: meta.title,
      artist: meta.artist,
      album: meta.album ?? '',
      durationSec: meta.durationSec,
      file,
      license: meta.license,
      licenseUrl: meta.licenseUrl,
      sourceUrl: meta.sourceUrl,
      modified: meta.modified,
      ...(meta.attribution ? { attribution: meta.attribution } : {}),
      ...(meta.sha256 ? { sha256: meta.sha256 } : {}),
      localExists,
      pagesAudioUrl: file ? buildPagesAudioUrl(file, pagesBaseUrl) : '',
    });
  }

  return {
    metaDir,
    tracksDir,
    tracksJsonPath,
    existingMeta,
    catalog,
    enrichedTracks: mergedTracks,
  };
}

export function findMissingLocalAudio(rootDir, excludeIds = new Set()) {
  const { tracksDir, existingMeta, catalog } = readExistingState(rootDir);
  const missing = [];
  const seen = new Set();

  const checkItem = (item) => {
    if (!item || excludeIds.has(item.id) || seen.has(item.id)) return;
    seen.add(item.id);
    const file = item.file;
    if (!file || !isValidCleanMp3Filename(file)) return;
    const fullPath = assertSafeChildPath(tracksDir, file);
    if (!existsSync(fullPath)) {
      missing.push({
        id: item.id,
        title: item.title || '',
        artist: item.artist || '',
        file,
      });
    }
  };

  for (const m of existingMeta) checkItem(m);
  for (const t of catalog.tracks) checkItem(t);
  return missing;
}

export function findDuplicateContent(rootDir, sha256, hash8) {
  const { tracksDir, existingMeta, catalog } = readExistingState(rootDir);

  for (const m of existingMeta) {
    if (typeof m.sha256 === 'string' && m.sha256.toLowerCase() === sha256.toLowerCase()) {
      return {
        matchType: 'sha256',
        file: m.file,
        id: m.id ?? null,
        title: m.title ?? null,
        artist: m.artist ?? null,
      };
    }
  }

  if (existsSync(tracksDir)) {
    const metaByFile = new Map(existingMeta.map((m) => [m.file, m]));
    for (const fileName of readdirSync(tracksDir)) {
      if (!isValidCleanMp3Filename(fileName)) continue;
      const fullPath = assertSafeChildPath(tracksDir, fileName);
      const stat = statSync(fullPath);
      if (!stat.isFile()) continue;
      const digest = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
      if (digest === sha256) {
        const matchedMeta = metaByFile.get(fileName);
        return {
          matchType: 'sha256',
          file: fileName,
          id: matchedMeta?.id ?? null,
          title: matchedMeta?.title ?? null,
          artist: matchedMeta?.artist ?? null,
        };
      }
    }
  }

  const targetHash8 = String(hash8 || sha256.slice(0, 8)).toLowerCase();
  const allEntries = [...existingMeta, ...catalog.tracks];
  for (const entry of allEntries) {
    const fileHash8 = extractHash8FromFilename(entry.file);
    if (fileHash8 && fileHash8 === targetHash8) {
      return {
        matchType: 'hash8',
        file: entry.file,
        id: entry.id ?? null,
        title: entry.title ?? null,
        artist: entry.artist ?? null,
      };
    }
  }

  return null;
}

export function findDuplicateBySha256(rootDir, sha256) {
  return findDuplicateContent(rootDir, sha256, sha256.slice(0, 8));
}

export async function inspectMp3Buffer(buffer, originalName, options = {}) {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const metadata = await validateMp3Buffer(buffer, originalName, maxUploadBytes);

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const hash8 = sha256.slice(0, 8);
  const rawDuration = metadata?.format?.duration;
  const durationSec =
    typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0
      ? Math.round(rawDuration)
      : null;

  const title = typeof metadata?.common?.title === 'string' ? metadata.common.title.trim() : '';
  const artist =
    typeof metadata?.common?.artist === 'string'
      ? metadata.common.artist.trim()
      : typeof metadata?.common?.albumartist === 'string'
        ? metadata.common.albumartist.trim()
        : '';
  const album = typeof metadata?.common?.album === 'string' ? metadata.common.album.trim() : '';
  const copyright =
    typeof metadata?.common?.copyright === 'string' ? metadata.common.copyright.trim() : '';
  const sourceHints = extractSourceHints(metadata);

  const { existingMeta, catalog } = readExistingState(rootDir, options);
  const existingIds = new Set(existingMeta.map((m) => m.id));
  const duplicateFile = findDuplicateContent(rootDir, sha256, hash8);

  const suggestedId = title && artist ? generateUniqueId(artist, title, existingIds) : '';
  const suggestedFile = title && artist ? generateTargetFilename(artist, title, hash8) : '';

  return {
    sha256,
    hash8,
    sizeBytes: buffer.length,
    durationSec,
    title,
    artist,
    album,
    copyright,
    sourceHints,
    suggestedId,
    suggestedFile,
    duplicateFile,
    trackCount: catalog.tracks.length,
    maxTracks: MAX_TRACKS,
  };
}

export function validateTrackSubmission(fields, context) {
  const { existingMeta = [], existingTracks = [], hash8, duplicateFile = null } = context;

  const fieldErrors = {};
  const title = typeof fields.title === 'string' ? fields.title.trim() : '';
  const artist = typeof fields.artist === 'string' ? fields.artist.trim() : '';
  const album = typeof fields.album === 'string' ? fields.album.trim() : '';
  const license = typeof fields.license === 'string' ? fields.license.trim() : '';
  const sourceUrl = typeof fields.sourceUrl === 'string' ? fields.sourceUrl.trim() : '';
  const attribution = typeof fields.attribution === 'string' ? fields.attribution.trim() : '';
  const modified =
    fields.modified === true || fields.modified === 'true' || fields.modified === 'on';
  const confirmDuplicateArtistTitle =
    fields.confirmDuplicateArtistTitle === true ||
    fields.confirmDuplicateArtistTitle === 'true';

  const rawDuration = Number(fields.durationSec);
  const durationSec = Number.isFinite(rawDuration) ? Math.round(rawDuration) : NaN;

  const existingIds = new Set([
    ...existingMeta.map((m) => m.id),
    ...existingTracks.map((t) => t.id),
  ]);

  if (existingMeta.length >= MAX_TRACKS || existingTracks.length >= MAX_TRACKS) {
    fieldErrors.catalog = `Kho nhạc đã đạt giới hạn tối đa ${MAX_TRACKS} bài.`;
  }

  if (duplicateFile) {
    const reason =
      duplicateFile.matchType === 'hash8'
        ? `trùng tiền tố hash 8 ký tự (${hash8}) với tệp`
        : 'trùng nội dung (SHA-256) với tệp';
    fieldErrors.file = `Tệp MP3 ${reason} đã có: ${duplicateFile.file}`;
  }

  if (!title) {
    fieldErrors.title = 'Vui lòng nhập Title.';
  } else if (title.length > 200) {
    fieldErrors.title = 'Title không được vượt quá 200 ký tự.';
  }

  if (!artist) {
    fieldErrors.artist = 'Vui lòng nhập Artist.';
  } else if (artist.length > 200) {
    fieldErrors.artist = 'Artist không được vượt quá 200 ký tự.';
  }

  if (album.length > 200) {
    fieldErrors.album = 'Album không được vượt quá 200 ký tự.';
  }

  const licenseInfo = LICENSE_MAP[license];
  if (!licenseInfo) {
    fieldErrors.license = 'Vui lòng chọn một giấy phép hợp lệ.';
  } else if (!isValidHttpsUrl(licenseInfo.url, 500)) {
    fieldErrors.licenseUrl = 'licenseUrl phải là URL https hợp lệ (≤ 500 ký tự).';
  }

  if (!sourceUrl) {
    fieldErrors.sourceUrl = 'Vui lòng nhập sourceUrl.';
  } else if (sourceUrl.length > 500) {
    fieldErrors.sourceUrl = 'sourceUrl không được vượt quá 500 ký tự.';
  } else if (!isValidHttpsUrl(sourceUrl, 500)) {
    fieldErrors.sourceUrl = 'sourceUrl phải là URL https:// hợp lệ.';
  }

  if (attribution.length > 500) {
    fieldErrors.attribution = 'Attribution không được vượt quá 500 ký tự.';
  } else if (licenseInfo?.requiresAttribution && !attribution) {
    fieldErrors.attribution = `Giấy phép ${license} bắt buộc phải có câu ghi công (Attribution).`;
  }

  if (!Number.isInteger(durationSec) || durationSec < 0 || durationSec > 86400) {
    fieldErrors.durationSec = 'durationSec phải là số nguyên từ 0 đến 86400 giây.';
  }

  let id = typeof fields.id === 'string' && fields.id.trim() ? fields.id.trim() : '';
  if (!id && title && artist) {
    id = generateUniqueId(artist, title, existingIds);
  }
  if (!id || !/^[a-z0-9-]{1,80}$/.test(id) || id.length > 200) {
    fieldErrors.id = 'id không hợp lệ (chỉ gồm a-z, 0-9, dấu - và ≤ 80 ký tự).';
  } else if (existingIds.has(id)) {
    fieldErrors.id = `id "${id}" đã tồn tại trong kho nhạc.`;
  }

  let file = '';
  if (title && artist && hash8) {
    try {
      file = generateTargetFilename(artist, title, hash8);
    } catch (err) {
      fieldErrors.file = err.message;
    }
  }
  if (file && !isValidCleanMp3Filename(file)) {
    fieldErrors.file = 'Tên tệp đích không hợp lệ.';
  }

  const duplicateArtistTitle = existingMeta.find(
    (m) =>
      String(m.artist ?? '').trim().toLowerCase() === artist.toLowerCase() &&
      String(m.title ?? '').trim().toLowerCase() === title.toLowerCase(),
  );

  if (duplicateArtistTitle && !confirmDuplicateArtistTitle) {
    fieldErrors.duplicateArtistTitle = `Đã có bài "${duplicateArtistTitle.title}" của "${duplicateArtistTitle.artist}" (id: ${duplicateArtistTitle.id}). Xác nhận ghi đè cảnh báo nếu vẫn muốn thêm.`;
  }

  const valid = Object.keys(fieldErrors).length === 0;
  return {
    valid,
    fieldErrors,
    duplicateArtistTitle: duplicateArtistTitle || null,
    normalized: valid
      ? {
          id,
          title,
          artist,
          album,
          durationSec,
          file,
          license: licenseInfo.code,
          licenseUrl: licenseInfo.url,
          sourceUrl,
          modified,
          attribution,
        }
      : null,
  };
}

function writeBufferAtomic(targetPath, data) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
  try {
    writeFileSync(tmpPath, data);
    renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

// ============================================================================
// Pure Git Output Parsers, Safety Gates & Command Builders (8b, 8d, 8e, 8g)
// ============================================================================

export function parseGitStatusPorcelain(statusOutput = '') {
  const entries = [];
  for (const rawLine of String(statusOutput).split(/\r?\n/)) {
    if (!rawLine) continue;
    const xy = rawLine.slice(0, 2);
    let rawPath = rawLine.slice(3);
    if (rawPath.includes(' -> ')) {
      rawPath = rawPath.split(' -> ').pop();
    }
    if (rawPath.startsWith('"') && rawPath.endsWith('"')) {
      rawPath = rawPath.slice(1, -1);
    }
    const path = rawPath.replace(/\\/g, '/');
    const indexStatus = xy[0] || ' ';
    const worktreeStatus = xy[1] || ' ';
    entries.push({
      xy,
      indexStatus,
      worktreeStatus,
      path,
      isDeleted: indexStatus === 'D' || worktreeStatus === 'D',
      isMp3: /\.mp3$/i.test(path),
    });
  }
  return {
    isClean: entries.length === 0,
    entries,
    deletedMp3Paths: entries.filter((e) => e.isDeleted && e.isMp3).map((e) => e.path),
  };
}

export function parseSparseCheckoutList(listOutput = '') {
  return String(listOutput)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

export function evaluateSparseTracksSafety({ sparseEnabled, sparsePatterns = [] }) {
  if (!sparseEnabled) {
    return {
      sparseEnabled: false,
      docsTracksOutsideSparse: true,
      allowed: true,
      reason: null,
    };
  }

  const patterns = Array.isArray(sparsePatterns) ? sparsePatterns : parseSparseCheckoutList(sparsePatterns);
  if (patterns.length === 0) {
    return {
      sparseEnabled: true,
      docsTracksOutsideSparse: false,
      allowed: false,
      reason:
        'Chốt an toàn: sparse-checkout đang bật nhưng danh sách mẫu rỗng (docs/tracks/ chưa nằm ngoài vùng sparse).',
    };
  }

  const isNoCone = patterns.some((p) => p.startsWith('!') || p.startsWith('/') || p.includes('*'));
  let docsTracksOutsideSparse = false;

  if (isNoCone) {
    let tracksIncluded = false;
    for (const raw of patterns) {
      const p = raw.replace(/\\/g, '/');
      if (p === '/*' || p === '/' || p === '/**' || p === '/docs' || p === '/docs/' || p === '/docs/**') {
        tracksIncluded = true;
      } else if (
        p === '!/docs/tracks/*.mp3' ||
        p === '!/docs/tracks/' ||
        p === '!/docs/tracks' ||
        p === '!/docs/tracks/**' ||
        p === '!/docs/tracks/*'
      ) {
        tracksIncluded = false;
      } else if (
        p === '/docs/tracks' ||
        p === '/docs/tracks/' ||
        p === '/docs/tracks/*' ||
        p === '/docs/tracks/**' ||
        p === '/docs/tracks/*.mp3' ||
        p === 'docs/tracks/' ||
        p === 'docs/tracks/*.mp3'
      ) {
        tracksIncluded = true;
      }
    }
    docsTracksOutsideSparse = !tracksIncluded;
  } else {
    // Cone mode: directory list
    const includesTracks = patterns.some((raw) => {
      const clean = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      return clean === '' || clean === '.' || clean === 'docs' || clean === 'docs/tracks';
    });
    docsTracksOutsideSparse = !includesTracks;
  }

  if (!docsTracksOutsideSparse) {
    return {
      sparseEnabled: true,
      docsTracksOutsideSparse: false,
      allowed: false,
      reason:
        "Chốt an toàn: từ chối ghi vì sparse-checkout đang bật nhưng docs/tracks/ chưa nằm ngoài vùng sparse. Hãy chạy: git sparse-checkout set --no-cone '/*' '!/docs/tracks/*.mp3'",
    };
  }

  return {
    sparseEnabled: true,
    docsTracksOutsideSparse: true,
    allowed: true,
    reason: null,
  };
}

export function validateCommitStatusSafety(statusOutput, allowedDeletedMp3Paths = []) {
  const parsed = parseGitStatusPorcelain(statusOutput);
  const allowedSet = new Set(
    allowedDeletedMp3Paths.map((p) => String(p).replace(/\\/g, '/')),
  );
  const unexpectedDeletedMp3s = parsed.deletedMp3Paths.filter((p) => !allowedSet.has(p));

  if (unexpectedDeletedMp3s.length > 0) {
    return {
      allowed: false,
      unexpectedDeletedMp3s,
      reason: `Chốt an toàn: Không cho Commit vì git status có tệp .mp3 ở trạng thái D không do công cụ gây ra: ${unexpectedDeletedMp3s.join(', ')}`,
    };
  }

  return {
    allowed: true,
    unexpectedDeletedMp3s: [],
    reason: null,
  };
}

export function validateReapplySafety({ sparseSafety, statusOutput }) {
  if (!sparseSafety.sparseEnabled) {
    return {
      allowed: false,
      reason: 'Kho hiện tại chưa bật sparse-checkout nên không thể reapply.',
    };
  }
  if (!sparseSafety.docsTracksOutsideSparse) {
    return {
      allowed: false,
      reason: sparseSafety.reason,
    };
  }
  const status = parseGitStatusPorcelain(statusOutput);
  if (!status.isClean) {
    return {
      allowed: false,
      reason:
        'Chốt an toàn: Chỉ được phép chạy git sparse-checkout reapply khi working tree sạch (không còn tệp chưa commit).',
    };
  }
  return { allowed: true, reason: null };
}

export function buildAddGitCommands({ addPaths, message }) {
  const paths = [...new Set(addPaths.map(validateGitRelativePath))];
  return [
    ['add', '--sparse', '--', ...paths],
    ['commit', '-m', message, '--', ...paths],
  ];
}

export function buildDeleteGitCommands({ addPaths = [], removePaths = [], message }) {
  const safeAdd = [...new Set(addPaths.map(validateGitRelativePath))];
  const safeRm = [...new Set(removePaths.map(validateGitRelativePath))];
  const all = [...new Set([...safeAdd, ...safeRm])];
  const cmds = [];
  if (safeRm.length > 0) {
    cmds.push(['rm', '--sparse', '--ignore-unmatch', '-f', '--', ...safeRm]);
  }
  if (safeAdd.length > 0) {
    cmds.push(['add', '--sparse', '--', ...safeAdd]);
  }
  cmds.push(['commit', '-m', message, '--', ...all]);
  return cmds;
}

export function buildReapplyGitCommands() {
  return [['sparse-checkout', 'reapply']];
}

export function buildSparseInitCommands() {
  return [['sparse-checkout', 'set', '--no-cone', '/*', '!/docs/tracks/*.mp3']];
}

export async function isGitRepo(rootDir, { gitRunner } = {}) {
  const runGit = gitRunner || createDefaultGitRunner(rootDir);
  try {
    const { stdout } = await runGit(['rev-parse', '--is-inside-work-tree']);
    return stdout.trim() === 'true';
  } catch {
    return false;
  }
}

export async function inspectSparseCheckoutConfig(rootDir, { gitRunner } = {}) {
  const runGit = gitRunner || createDefaultGitRunner(rootDir);
  if (!(await isGitRepo(rootDir, { gitRunner: runGit }))) {
    return {
      gitAvailable: false,
      sparseEnabled: false,
      sparsePatterns: [],
      docsTracksOutsideSparse: true,
      allowed: true,
      reason: null,
    };
  }

  let sparseEnabled = false;
  try {
    const { stdout } = await runGit(['config', '--bool', 'core.sparseCheckout']);
    sparseEnabled = stdout.trim().toLowerCase() === 'true';
  } catch {
    sparseEnabled = false;
  }

  let sparsePatterns = [];
  if (sparseEnabled) {
    try {
      const { stdout } = await runGit(['sparse-checkout', 'list']);
      sparsePatterns = parseSparseCheckoutList(stdout);
    } catch {
      sparsePatterns = [];
    }
  }

  const safety = evaluateSparseTracksSafety({ sparseEnabled, sparsePatterns });
  return {
    gitAvailable: true,
    sparsePatterns,
    ...safety,
  };
}

export async function checkSparseWriteSafety(rootDir, { gitRunner } = {}) {
  const info = await inspectSparseCheckoutConfig(rootDir, { gitRunner });
  if (!info.allowed) {
    const err = new Error(info.reason);
    err.statusCode = 409;
    err.code = 'SPARSE_TRACKS_NOT_EXCLUDED';
    throw err;
  }
  return info;
}

export async function addTrack({
  rootDir,
  buffer,
  originalName,
  fields,
  maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES,
  gitRunner,
  _testHooks = {},
}) {
  const resolvedRoot = resolve(rootDir);
  await checkSparseWriteSafety(resolvedRoot, { gitRunner });

  const metadata = await validateMp3Buffer(buffer, originalName, maxUploadBytes);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const hash8 = sha256.slice(0, 8);

  const rawDuration = metadata?.format?.duration;
  const parsedDuration =
    typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0
      ? Math.round(rawDuration)
      : null;

  const effectiveFields = {
    ...fields,
    durationSec:
      fields.durationSec !== undefined && fields.durationSec !== '' && fields.durationSec !== null
        ? fields.durationSec
        : parsedDuration,
  };

  const { metaDir, tracksDir, existingMeta, catalog } = readExistingState(resolvedRoot);
  const duplicateFile = findDuplicateContent(resolvedRoot, sha256, hash8);

  const validation = validateTrackSubmission(effectiveFields, {
    existingMeta,
    existingTracks: catalog.tracks,
    hash8,
    duplicateFile,
  });

  if (!validation.valid) {
    const error = new Error('Dữ liệu bài hát không hợp lệ.');
    error.statusCode = 400;
    error.fieldErrors = validation.fieldErrors;
    error.duplicateArtistTitle = validation.duplicateArtistTitle;
    throw error;
  }

  const data = validation.normalized;
  const maxOrder = existingMeta.reduce((acc, m) => {
    const ord = Number.isInteger(m.order) ? m.order : 1000;
    return Math.max(acc, ord);
  }, 0);

  const metaRecord = {
    id: data.id,
    title: data.title,
    artist: data.artist,
    ...(data.album ? { album: data.album } : {}),
    durationSec: data.durationSec,
    file: data.file,
    license: data.license,
    licenseUrl: data.licenseUrl,
    sourceUrl: data.sourceUrl,
    modified: data.modified,
    order: maxOrder + 1,
    ...(data.attribution ? { attribution: data.attribution } : {}),
    sha256,
  };

  const mp3Path = assertSafeChildPath(tracksDir, data.file);
  const metaPath = assertSafeChildPath(metaDir, `${data.id}.json`);

  if (existsSync(mp3Path)) {
    const err = new Error(`Tệp âm thanh đích đã tồn tại: ${data.file}`);
    err.statusCode = 409;
    throw err;
  }
  if (existsSync(metaPath)) {
    const err = new Error(`Tệp metadata đích đã tồn tại: ${data.id}.json`);
    err.statusCode = 409;
    throw err;
  }

  let mp3Written = false;
  let metaWritten = false;

  try {
    writeBufferAtomic(mp3Path, buffer);
    mp3Written = true;

    if (typeof _testHooks.afterMp3Write === 'function') {
      await _testHooks.afterMp3Write({ mp3Path, metaPath });
    }

    writeBufferAtomic(metaPath, JSON.stringify(metaRecord, null, 2) + '\n');
    metaWritten = true;

    if (typeof _testHooks.beforeBuild === 'function') {
      await _testHooks.beforeBuild({ mp3Path, metaPath });
    }

    if (!existsSync(mp3Path)) {
      throw new Error(`Tệp âm thanh vừa ghi không tồn tại trên đĩa: ${data.file}`);
    }

    const unexpectedMissingMp3s = findMissingLocalAudio(resolvedRoot, new Set([data.id]));
    const built = buildCatalog({
      rootDir: resolvedRoot,
      skipFileCheck: unexpectedMissingMp3s.length > 0,
      quiet: true,
    });
    const addedTrack = built.catalog.tracks.find((t) => t.id === data.id);

    const addPaths = [
      relative(resolvedRoot, mp3Path).replace(/\\/g, '/'),
      relative(resolvedRoot, metaPath).replace(/\\/g, '/'),
      'docs/tracks.json',
      'docs/LICENSES.md',
    ];

    return {
      meta: metaRecord,
      track: addedTrack,
      catalog: built.catalog,
      addPaths,
      removePaths: [],
      affectedPaths: addPaths,
      missingLocalAudio: unexpectedMissingMp3s,
    };
  } catch (err) {
    if (metaWritten && existsSync(metaPath)) {
      try {
        unlinkSync(metaPath);
      } catch {
        /* ignore */
      }
    }
    if (mp3Written && existsSync(mp3Path)) {
      try {
        unlinkSync(mp3Path);
      } catch {
        /* ignore */
      }
    }
    throw err;
  }
}

export async function deleteTracks({ rootDir, ids, gitRunner, _testHooks = {} }) {
  const resolvedRoot = resolve(rootDir);
  await checkSparseWriteSafety(resolvedRoot, { gitRunner });

  if (!Array.isArray(ids) || ids.length === 0) {
    const err = new Error('Danh sách id cần xóa không được rỗng.');
    err.statusCode = 400;
    throw err;
  }

  const uniqueIds = [];
  const seen = new Set();
  for (const rawId of ids) {
    if (typeof rawId !== 'string' || !/^[a-z0-9-]+$/.test(rawId) || rawId.length > 80) {
      const err = new Error(`id không hợp lệ: ${String(rawId)}`);
      err.statusCode = 400;
      throw err;
    }
    if (!seen.has(rawId)) {
      seen.add(rawId);
      uniqueIds.push(rawId);
    }
  }

  const { metaDir, tracksDir, existingMeta } = readExistingState(resolvedRoot);
  const metaById = new Map(existingMeta.map((m) => [m.id, m]));

  const targets = [];
  for (const id of uniqueIds) {
    const meta = metaById.get(id);
    if (!meta) {
      const err = new Error(`Không tìm thấy bài hát với id "${id}".`);
      err.statusCode = 404;
      throw err;
    }
    if (!isValidCleanMp3Filename(meta.file)) {
      const err = new Error(`Tên tệp trong metadata không hợp lệ cho id "${id}": ${meta.file}`);
      err.statusCode = 400;
      throw err;
    }
    const metaPath = assertSafeChildPath(metaDir, `${id}.json`);
    const mp3Path = assertSafeChildPath(tracksDir, meta.file);
    targets.push({ id, meta, metaPath, mp3Path });
  }

  const backups = [];
  try {
    for (const t of targets) {
      backups.push({ path: t.metaPath, content: readFileSync(t.metaPath, 'utf8') });
      unlinkSync(t.metaPath);
    }
  } catch (err) {
    for (const b of backups) {
      try {
        writeFileSync(b.path, b.content, 'utf8');
      } catch {
        /* ignore */
      }
    }
    throw err;
  }

  const unexpectedMissingMp3s = findMissingLocalAudio(resolvedRoot, new Set(uniqueIds));

  let built;
  try {
    built = buildCatalog({
      rootDir: resolvedRoot,
      skipFileCheck: unexpectedMissingMp3s.length > 0,
      quiet: true,
    });
  } catch (err) {
    for (const b of backups) {
      try {
        writeFileSync(b.path, b.content, 'utf8');
      } catch {
        /* ignore */
      }
    }
    throw err;
  }

  const deletedAudioFiles = [];
  const missingAudioFiles = [];
  const leftoverAudioFiles = [];

  for (const t of targets) {
    if (!existsSync(t.mp3Path)) {
      missingAudioFiles.push(t.meta.file);
      continue;
    }
    try {
      if (typeof _testHooks.unlinkMp3 === 'function') {
        _testHooks.unlinkMp3(t.mp3Path, t.meta.file);
      } else {
        unlinkSync(t.mp3Path);
      }
      deletedAudioFiles.push(t.meta.file);
    } catch (err) {
      leftoverAudioFiles.push({ file: t.meta.file, error: err.message });
    }
  }

  const removePaths = [
    ...targets.map((t) => relative(resolvedRoot, t.mp3Path).replace(/\\/g, '/')),
    ...targets.map((t) => relative(resolvedRoot, t.metaPath).replace(/\\/g, '/')),
  ];
  const addPaths = ['docs/tracks.json', 'docs/LICENSES.md'];
  const affectedPaths = [...removePaths, ...addPaths];

  return {
    deletedIds: targets.map((t) => t.id),
    deletedTitles: targets.map((t) => ({ id: t.id, title: t.meta.title, artist: t.meta.artist })),
    deletedMetaFiles: targets.map((t) => `${t.id}.json`),
    deletedAudioFiles,
    missingAudioFiles,
    leftoverAudioFiles,
    missingLocalAudio: unexpectedMissingMp3s,
    catalog: built.catalog,
    addPaths,
    removePaths,
    affectedPaths,
  };
}

function validateGitRelativePath(relPath) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error('Đường dẫn git không hợp lệ.');
  }
  const normalized = relPath.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('-') ||
    normalized.includes('..') ||
    normalized.includes('\0')
  ) {
    throw new Error(`Đường dẫn git không an toàn: ${relPath}`);
  }
  const allowed =
    normalized === 'docs/tracks.json' ||
    normalized === 'docs/LICENSES.md' ||
    /^docs\/meta\/[a-z0-9-]+\.json$/.test(normalized) ||
    /^docs\/tracks\/[A-Za-z0-9._-]+\.mp3$/.test(normalized);
  if (!allowed) {
    throw new Error(`Chỉ cho phép git thao tác với các tệp nhạc/danh mục trong docs/: ${relPath}`);
  }
  return normalized;
}

export async function checkGitRemoteStatus(rootDir, { fetch = true, timeoutMs = 8000, gitRunner } = {}) {
  const runGit = gitRunner || createDefaultGitRunner(rootDir);
  if (!(await isGitRepo(rootDir, { gitRunner: runGit }))) {
    return {
      gitAvailable: false,
      hasRemote: false,
      upstream: null,
      behindCount: 0,
      aheadCount: 0,
      fetched: false,
      warning: null,
    };
  }

  let upstream = null;
  try {
    const { stdout } = await runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    upstream = stdout.trim() || null;
  } catch {
    try {
      const { stdout: branchOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
      const { stdout: remotesOut } = await runGit(['remote']);
      const branch = branchOut.trim();
      const remotes = remotesOut.trim().split(/\s+/).filter(Boolean);
      if (remotes.includes('origin') && branch && branch !== 'HEAD') {
        upstream = `origin/${branch}`;
      }
    } catch {
      /* no remote/branch */
    }
  }

  if (!upstream) {
    return {
      gitAvailable: true,
      hasRemote: false,
      upstream: null,
      behindCount: 0,
      aheadCount: 0,
      fetched: false,
      warning: null,
    };
  }

  let fetched = false;
  let fetchError = null;
  if (fetch) {
    try {
      await runGit(['fetch', '--quiet'], { timeoutMs });
      fetched = true;
    } catch (err) {
      fetchError = [err.stderr, err.message].filter(Boolean).join(' ').trim();
    }
  }

  let behindCount = 0;
  let aheadCount = 0;
  try {
    const { stdout } = await runGit(['rev-list', '--left-right', '--count', `HEAD...${upstream}`]);
    const parts = stdout.trim().split(/\s+/).map(Number);
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      aheadCount = parts[0];
      behindCount = parts[1];
    }
  } catch {
    /* ignore */
  }

  let warning = null;
  if (behindCount > 0) {
    warning = `Cảnh báo: Nhánh cục bộ đang đi sau remote (${upstream}) ${behindCount} commit. Nên cập nhật (git pull --rebase) trước khi commit/push.`;
  } else if (fetchError) {
    warning = `Lưu ý: Không thể chạy git fetch (${fetchError}). Đã kiểm tra trạng thái cục bộ.`;
  }

  return {
    gitAvailable: true,
    hasRemote: true,
    upstream,
    behindCount,
    aheadCount,
    fetched,
    fetchError,
    warning,
  };
}

async function runGitCommandWithSparseFallback(runGit, args) {
  try {
    return await runGit(args);
  } catch (err) {
    const msg = String(err.stderr || err.message || '');
    if (args.includes('--sparse') && msg.includes('unknown option') && msg.includes('sparse')) {
      return await runGit(args.filter((a) => a !== '--sparse'));
    }
    throw err;
  }
}

export async function getGitDiffStat(rootDir, pathsOrObj = [], { gitRunner } = {}) {
  const runGit = gitRunner || createDefaultGitRunner(rootDir);
  if (!(await isGitRepo(rootDir, { gitRunner: runGit }))) {
    return { gitAvailable: false, diffStat: '', statusText: '' };
  }
  const paths = Array.isArray(pathsOrObj)
    ? pathsOrObj
    : [...(pathsOrObj.addPaths || []), ...(pathsOrObj.removePaths || [])];
  const safePaths = [...new Set(paths.map(validateGitRelativePath))];
  if (safePaths.length === 0) {
    return { gitAvailable: true, diffStat: '', statusText: '' };
  }
  try {
    const [{ stdout: diffOut }, { stdout: statusOut }] = await Promise.all([
      runGit(['diff', '--stat', '--', ...safePaths]),
      runGit(['status', '--short', '--', ...safePaths]),
    ]);
    return {
      gitAvailable: true,
      diffStat: diffOut.trim(),
      statusText: statusOut.trim(),
    };
  } catch (err) {
    return {
      gitAvailable: true,
      diffStat: '',
      statusText: '',
      error: [err.stdout, err.stderr, err.message].filter(Boolean).join('\n'),
    };
  }
}

export async function commitGitPaths(
  rootDir,
  { addPaths = [], removePaths = [], paths = [], message, gitRunner, skipDiskCheck = false },
) {
  const resolvedRoot = resolve(rootDir);
  const runGit = gitRunner || createDefaultGitRunner(resolvedRoot);
  if (!(await isGitRepo(resolvedRoot, { gitRunner: runGit }))) {
    const err = new Error('Thư mục hiện tại không phải Git repository.');
    err.statusCode = 400;
    throw err;
  }

  const cleanMsg = String(message ?? '').trim();
  if (!cleanMsg || cleanMsg.length > 500 || /[\r\n\0]/.test(cleanMsg)) {
    const err = new Error('Thông điệp commit phải là một dòng hợp lệ (1–500 ký tự).');
    err.statusCode = 400;
    throw err;
  }

  let resolvedAdd = addPaths.map(validateGitRelativePath);
  let resolvedRemove = removePaths.map(validateGitRelativePath);

  if (resolvedAdd.length === 0 && resolvedRemove.length === 0 && Array.isArray(paths)) {
    for (const p of paths.map(validateGitRelativePath)) {
      if (existsSync(join(resolvedRoot, p))) {
        resolvedAdd.push(p);
      } else {
        resolvedRemove.push(p);
      }
    }
  }

  resolvedAdd = [...new Set(resolvedAdd)];
  resolvedRemove = [...new Set(resolvedRemove)];

  // Safeguard 8(d): never stage an addPath that is missing on disk
  if (!skipDiskCheck) {
    for (const p of resolvedAdd) {
      if (!existsSync(join(resolvedRoot, p))) {
        const err = new Error(`Không đưa vào commit vì tệp bị thiếu trên đĩa: ${p}`);
        err.statusCode = 400;
        throw err;
      }
    }
  }

  // Safeguard 8(g): block Commit if git status has any MP3 in D state not caused by the tool
  const { stdout: statusOut } = await runGit(['status', '--porcelain']);
  const statusSafety = validateCommitStatusSafety(statusOut, resolvedRemove);
  if (!statusSafety.allowed) {
    const err = new Error(statusSafety.reason);
    err.statusCode = 409;
    err.code = 'UNEXPECTED_DELETED_MP3';
    throw err;
  }

  const allPaths = [...new Set([...resolvedAdd, ...resolvedRemove])];
  if (allPaths.length === 0) {
    const err = new Error('Không có đường dẫn nào để commit.');
    err.statusCode = 400;
    throw err;
  }

  const cmds =
    resolvedRemove.length > 0
      ? buildDeleteGitCommands({ addPaths: resolvedAdd, removePaths: resolvedRemove, message: cleanMsg })
      : buildAddGitCommands({ addPaths: resolvedAdd, message: cleanMsg });

  try {
    let lastOut = '';
    for (const args of cmds) {
      const { stdout, stderr } = await runGitCommandWithSparseFallback(runGit, args);
      lastOut = [stdout, stderr].filter(Boolean).join('\n').trim();
    }
    return { ok: true, output: lastOut, commands: cmds };
  } catch (err) {
    const raw = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    const error = new Error(raw || 'git commit thất bại.');
    error.statusCode = 500;
    error.rawOutput = raw;
    throw error;
  }
}

export async function reapplySparseCheckout(rootDir, { gitRunner } = {}) {
  const resolvedRoot = resolve(rootDir);
  const runGit = gitRunner || createDefaultGitRunner(resolvedRoot);
  if (!(await isGitRepo(resolvedRoot, { gitRunner: runGit }))) {
    const err = new Error('Thư mục hiện tại không phải Git repository.');
    err.statusCode = 400;
    throw err;
  }

  const sparseSafety = await inspectSparseCheckoutConfig(resolvedRoot, { gitRunner: runGit });
  const { stdout: statusOut } = await runGit(['status', '--porcelain']);
  const gate = validateReapplySafety({ sparseSafety, statusOutput: statusOut });

  if (!gate.allowed) {
    const err = new Error(gate.reason);
    err.statusCode = 409;
    throw err;
  }

  const cmds = buildReapplyGitCommands();
  try {
    const outputs = [];
    for (const args of cmds) {
      const { stdout, stderr } = await runGit(args);
      const txt = [stdout, stderr].filter(Boolean).join('\n').trim();
      if (txt) outputs.push(txt);
    }
    return {
      ok: true,
      commands: cmds,
      output: outputs.join('\n') || 'Đã chạy git sparse-checkout reapply thành công.',
    };
  } catch (err) {
    const raw = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    const error = new Error(raw || 'git sparse-checkout reapply thất bại.');
    error.statusCode = 500;
    error.rawOutput = raw;
    throw error;
  }
}

export async function pushGitChanges(rootDir, { gitRunner } = {}) {
  const runGit = gitRunner || createDefaultGitRunner(rootDir);
  if (!(await isGitRepo(rootDir, { gitRunner: runGit }))) {
    const err = new Error('Thư mục hiện tại không phải Git repository.');
    err.statusCode = 400;
    throw err;
  }
  try {
    const { stdout, stderr } = await runGit(['push']);
    return { ok: true, output: [stdout, stderr].filter(Boolean).join('\n').trim() };
  } catch (err) {
    const raw = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    const error = new Error(raw || 'git push thất bại.');
    error.statusCode = 500;
    error.rawOutput = raw;
    throw error;
  }
}
