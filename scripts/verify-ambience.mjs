import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_AMBIENCE_ROOT = path.resolve(__dirname, '..', 'docs', 'ambience');

export const ALLOWED_LICENSES = new Set([
  'CC0-1.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
  'CC-BY-SA-3.0',
  'CC-BY-SA-4.0',
]);

export const SAFE_OGG_FILENAME_RE = /^[a-z0-9._-]+\.ogg$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const NC_OR_ND_RE = /(?:^|[-_\s])(?:NC|ND)(?:[-_\s]|$)/i;

const EXPECTED_V1_ORDER = ['rain', 'wind', 'campfire'];
const EXPECTED_V1_ASSETS = new Map([
  [
    'rain',
    {
      bytes: 62618,
      sha256: 'd866cf9e87748b9c586011969cd16f0f9daa7fee9307e944fb52c3da8336fa1f',
    },
  ],
  [
    'wind',
    {
      bytes: 303550,
      sha256: '89085610e116d2cb04b867f477f26657dbdc3e578a1e4248c958af4490364603',
    },
  ],
  [
    'campfire',
    {
      bytes: 72221,
      sha256: '2779b4b9f83a82a67f4dd82dce7a5f2774fec1c0dfaa3b41e66f89662b8a8741',
    },
  ],
]);

function isValidHttpsUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function hasOggOpusFirstPacket(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 27) {
    return { ok: false, reason: 'tệp quá ngắn để là Ogg' };
  }
  if (buffer.subarray(0, 4).toString('ascii') !== 'OggS') {
    return { ok: false, reason: '4 byte đầu không phải chữ ký OggS' };
  }
  const segmentCount = buffer[26];
  const segmentTableEnd = 27 + segmentCount;
  if (buffer.length < segmentTableEnd) {
    return { ok: false, reason: 'bảng segment Ogg đầu tiên bị cắt cụt' };
  }
  let bodyLength = 0;
  for (let i = 27; i < segmentTableEnd; i += 1) {
    bodyLength += buffer[i];
  }
  const bodyEnd = segmentTableEnd + bodyLength;
  if (buffer.length < bodyEnd) {
    return { ok: false, reason: 'gói Ogg đầu tiên không đầy đủ' };
  }
  const firstPacket = buffer.subarray(segmentTableEnd, bodyEnd);
  if (!firstPacket.includes(Buffer.from('OpusHead', 'ascii'))) {
    return { ok: false, reason: 'không tìm thấy OpusHead trong gói Ogg đầu tiên' };
  }
  return { ok: true, reason: 'OggS + OpusHead hợp lệ' };
}

function isSafeFilename(filename) {
  if (typeof filename !== 'string' || filename.length === 0) {
    return false;
  }
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return false;
  }
  return SAFE_OGG_FILENAME_RE.test(filename);
}

/**
 * Kiểm tra một thư mục phiên bản ambience (ví dụ: docs/ambience/v1).
 * Chỉ đọc tệp, không ghi hay sửa đổi bất kỳ dữ liệu nào.
 */
export function verifyAmbienceVersionDir(versionDir, options = {}) {
  const resolvedDir = path.resolve(versionDir);
  const label = path.basename(resolvedDir);
  const checkV1Pins = options.checkV1Pins ?? false;
  const results = [];

  const record = (status, check, detail) => {
    results.push({ version: label, status, check, detail });
  };

  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    record('FAIL', 'directory', `không tìm thấy thư mục ${resolvedDir}`);
    return { ok: false, results };
  }

  const realDir = fs.realpathSync(resolvedDir);
  const manifestPath = path.join(realDir, 'ambience.json');
  if (!fs.existsSync(manifestPath)) {
    record('FAIL', 'ambience.json', 'thiếu tệp ambience.json');
    return { ok: false, results };
  }

  let manifest;
  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    manifest = JSON.parse(raw);
    record('OK', 'ambience.json:json', 'JSON hợp lệ');
  } catch (err) {
    record('FAIL', 'ambience.json:json', `JSON không hợp lệ (${err.message})`);
    return { ok: false, results };
  }

  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    record('FAIL', 'schema', 'ambience.json phải là object JSON');
    return { ok: false, results };
  }

  if (manifest.schemaVersion === 1) {
    record('OK', 'schemaVersion', 'schemaVersion === 1');
  } else {
    record('FAIL', 'schemaVersion', `kỳ vọng 1, nhận ${JSON.stringify(manifest.schemaVersion)}`);
  }

  if (!Array.isArray(manifest.channels) || manifest.channels.length === 0) {
    record('FAIL', 'channels', 'channels phải là mảng không rỗng');
    return { ok: false, results };
  }

  const channelIds = manifest.channels.map((c) => (c && typeof c === 'object' ? c.id : null));
  if (checkV1Pins) {
    const matchesV1 =
      channelIds.length === EXPECTED_V1_ORDER.length &&
      EXPECTED_V1_ORDER.every((id, idx) => channelIds[idx] === id);
    if (matchesV1) {
      record('OK', 'v1:channels', 'đúng 3 kênh rain, wind, campfire theo thứ tự');
    } else {
      record(
        'FAIL',
        'v1:channels',
        `v1 phải có đúng [${EXPECTED_V1_ORDER.join(', ')}], nhận [${channelIds.join(', ')}]`,
      );
    }
  } else {
    const seen = new Set();
    let dup = null;
    for (const id of channelIds) {
      if (typeof id !== 'string' || !id) {
        dup = '(id rỗng)';
        break;
      }
      if (seen.has(id)) {
        dup = id;
        break;
      }
      seen.add(id);
    }
    if (dup === null) {
      record('OK', 'channels:ids', `${channelIds.length} kênh hợp lệ, không trùng id`);
    } else {
      record('FAIL', 'channels:ids', `id kênh không hợp lệ hoặc trùng lặp: ${dup}`);
    }
  }

  const seenFiles = new Set();
  for (let i = 0; i < manifest.channels.length; i += 1) {
    const entry = manifest.channels[i];
    const chLabel = entry && typeof entry.id === 'string' && entry.id ? entry.id : `channels[${i}]`;

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      record('FAIL', `${chLabel}:entry`, 'mục kênh phải là object');
      continue;
    }

    // Kiểm tra tên tệp và chặn path traversal
    if (!isSafeFilename(entry.file)) {
      record(
        'FAIL',
        `${chLabel}:file`,
        `tên tệp không hợp lệ (${JSON.stringify(entry.file)}); phải khớp ^[a-z0-9._-]+\\.ogg$ và không chứa đường dẫn`,
      );
      continue;
    }

    if (seenFiles.has(entry.file)) {
      record('FAIL', `${chLabel}:file`, `tên tệp bị trùng lặp: ${entry.file}`);
    } else {
      seenFiles.add(entry.file);
    }

    const candidatePath = path.resolve(realDir, entry.file);
    if (!candidatePath.startsWith(realDir + path.sep)) {
      record('FAIL', `${chLabel}:file`, `đường dẫn vượt khỏi thư mục phiên bản: ${entry.file}`);
      continue;
    }

    if (!fs.existsSync(candidatePath)) {
      record('FAIL', `${chLabel}:exists`, `không tìm thấy tệp ${entry.file}`);
    } else {
      const lstat = fs.lstatSync(candidatePath);
      if (!lstat.isFile() || lstat.isSymbolicLink()) {
        record('FAIL', `${chLabel}:exists`, `${entry.file} phải là tệp thường (không phải symlink/thư mục)`);
      } else {
        const realFile = fs.realpathSync(candidatePath);
        if (!realFile.startsWith(realDir + path.sep)) {
          record('FAIL', `${chLabel}:exists`, `đường dẫn thực của ${entry.file} nằm ngoài thư mục phiên bản`);
        } else {
          const buf = fs.readFileSync(realFile);
          const actualBytes = buf.length;
          const actualSha = createHash('sha256').update(buf).digest('hex');

          // Kích thước bytes
          if (typeof entry.bytes === 'number' && Number.isInteger(entry.bytes) && entry.bytes === actualBytes) {
            record('OK', `${chLabel}:bytes`, `${actualBytes} byte`);
          } else {
            record(
              'FAIL',
              `${chLabel}:bytes`,
              `thực tế ${actualBytes} byte, manifest ghi ${JSON.stringify(entry.bytes)}`,
            );
          }

          // SHA-256
          if (typeof entry.sha256 === 'string' && SHA256_HEX_RE.test(entry.sha256) && entry.sha256 === actualSha) {
            record('OK', `${chLabel}:sha256`, actualSha);
          } else {
            record(
              'FAIL',
              `${chLabel}:sha256`,
              `thực tế ${actualSha}, manifest ghi ${JSON.stringify(entry.sha256)}`,
            );
          }

          // Đối chiếu bảng cố định của v1 nếu được bật
          if (checkV1Pins && EXPECTED_V1_ASSETS.has(entry.id)) {
            const pinned = EXPECTED_V1_ASSETS.get(entry.id);
            if (actualBytes === pinned.bytes && actualSha === pinned.sha256) {
              record('OK', `${chLabel}:v1-pin`, 'khớp dung lượng và SHA-256 chuẩn của v1');
            } else {
              record(
                'FAIL',
                `${chLabel}:v1-pin`,
                `lệch so với bảng chuẩn v1 (chuẩn: ${pinned.bytes} byte / ${pinned.sha256})`,
              );
            }
          }

          // Chữ ký OggS + OpusHead
          const sig = hasOggOpusFirstPacket(buf);
          if (sig.ok) {
            record('OK', `${chLabel}:ogg-opus`, sig.reason);
          } else {
            record('FAIL', `${chLabel}:ogg-opus`, sig.reason);
          }
        }
      }
    }

    // Kiểm tra giấy phép
    const license = entry.license;
    if (typeof license !== 'string' || license.trim().length === 0) {
      record('FAIL', `${chLabel}:license`, 'thiếu trường license');
    } else if (NC_OR_ND_RE.test(license)) {
      record('FAIL', `${chLabel}:license`, `không chấp nhận điều khoản NC/ND (${license})`);
    } else if (!ALLOWED_LICENSES.has(license)) {
      record(
        'FAIL',
        `${chLabel}:license`,
        `giấy phép không nằm trong danh sách cho phép (${license})`,
      );
    } else {
      record('OK', `${chLabel}:license`, license);
    }

    // Kiểm tra URL HTTPS
    if (isValidHttpsUrl(entry.licenseUrl)) {
      record('OK', `${chLabel}:licenseUrl`, entry.licenseUrl);
    } else {
      record('FAIL', `${chLabel}:licenseUrl`, `phải là URL https:// hợp lệ (${JSON.stringify(entry.licenseUrl)})`);
    }

    if (isValidHttpsUrl(entry.sourceUrl)) {
      record('OK', `${chLabel}:sourceUrl`, entry.sourceUrl);
    } else {
      record('FAIL', `${chLabel}:sourceUrl`, `phải là URL https:// hợp lệ (${JSON.stringify(entry.sourceUrl)})`);
    }

    // Bắt buộc attribution cho các giấy phép CC-BY* / CC-BY-SA* (và mục wind)
    const requiresAttribution =
      (typeof license === 'string' && license.startsWith('CC-BY')) || entry.id === 'wind';
    if (requiresAttribution) {
      if (typeof entry.attribution === 'string' && entry.attribution.trim().length > 0) {
        record('OK', `${chLabel}:attribution`, 'có ghi công hợp lệ');
      } else {
        record('FAIL', `${chLabel}:attribution`, `thiếu attribution bắt buộc cho ${chLabel} (${license})`);
      }
    }
  }

  const ok = results.every((r) => r.status === 'OK');
  return { ok, results };
}

export function discoverAmbienceVersionDirs(ambienceRoot = DEFAULT_AMBIENCE_ROOT) {
  if (!fs.existsSync(ambienceRoot) || !fs.statSync(ambienceRoot).isDirectory()) {
    return [];
  }
  return fs
    .readdirSync(ambienceRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^v\d+/.test(entry.name))
    .map((entry) => path.join(ambienceRoot, entry.name))
    .sort((a, b) => a.localeCompare(b));
}

function formatTable(results) {
  const statusWidth = 4;
  const verWidth = Math.max(7, ...results.map((r) => r.version.length));
  const checkWidth = Math.max(8, ...results.map((r) => r.check.length));
  const lines = [];
  for (const r of results) {
    lines.push(
      `${r.status.padEnd(statusWidth)} | ${r.version.padEnd(verWidth)} | ${r.check.padEnd(checkWidth)} | ${r.detail}`,
    );
  }
  return lines.join('\n');
}

function runCli() {
  const args = process.argv.slice(2);
  const dirs = args.length > 0 ? args.map((p) => path.resolve(p)) : discoverAmbienceVersionDirs();

  if (dirs.length === 0) {
    console.error('FAIL | - | discover | không tìm thấy thư mục docs/ambience/v*/ nào');
    process.exit(1);
  }

  let allOk = true;
  const allResults = [];
  for (const dir of dirs) {
    const isRealV1 =
      path.basename(dir) === 'v1' &&
      path.resolve(dir) === path.resolve(DEFAULT_AMBIENCE_ROOT, 'v1');
    const outcome = verifyAmbienceVersionDir(dir, { checkV1Pins: isRealV1 });
    if (!outcome.ok) {
      allOk = false;
    }
    allResults.push(...outcome.results);
  }

  console.log(formatTable(allResults));
  const okCount = allResults.filter((r) => r.status === 'OK').length;
  const failCount = allResults.length - okCount;
  console.log(`\nTổng kết: ${okCount} OK, ${failCount} FAIL`);
  process.exit(allOk ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
