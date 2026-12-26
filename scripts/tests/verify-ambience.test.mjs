import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { verifyAmbienceVersionDir } from '../verify-ambience.mjs';

function makeMinimalOggOpusBuffer(extraBytes = Buffer.from('test-payload')) {
  const payload = Buffer.concat([
    Buffer.from('OpusHead', 'ascii'),
    Buffer.from([1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]), // version=1, ch=1, 48000 Hz
    extraBytes,
  ]);
  assert.ok(payload.length <= 255, 'payload test phải vừa 1 segment');
  const header = Buffer.alloc(27 + 1);
  header.write('OggS', 0, 'ascii');
  header[4] = 0; // version
  header[5] = 0x02; // bos
  header[26] = 1; // 1 segment
  header[27] = payload.length;
  return Buffer.concat([header, payload]);
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function createTempVersionDir(t, { manifest, files = {} }) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fq-ambience-test-'));
  const versionDir = path.join(baseDir, 'v1');
  fs.mkdirSync(versionDir, { recursive: true });
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));

  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(versionDir, name), content);
  }
  if (manifest !== undefined) {
    fs.writeFileSync(
      path.join(versionDir, 'ambience.json'),
      typeof manifest === 'string' ? manifest : JSON.stringify(manifest, null, 2),
      'utf8',
    );
  }
  return versionDir;
}

function buildValidFixture() {
  const rainBuf = makeMinimalOggOpusBuffer(Buffer.from('rain'));
  const windBuf = makeMinimalOggOpusBuffer(Buffer.from('wind'));
  const campfireBuf = makeMinimalOggOpusBuffer(Buffer.from('campfire'));

  return {
    files: {
      'rain.ogg': rainBuf,
      'wind.ogg': windBuf,
      'campfire.ogg': campfireBuf,
    },
    manifest: {
      schemaVersion: 1,
      assetVersion: 'v1',
      channels: [
        {
          id: 'rain',
          file: 'rain.ogg',
          bytes: rainBuf.length,
          sha256: sha256Hex(rainBuf),
          license: 'CC0-1.0',
          licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          sourceUrl: 'https://opengameart.org/content/rain-on-window-loop',
        },
        {
          id: 'wind',
          file: 'wind.ogg',
          bytes: windBuf.length,
          sha256: sha256Hex(windBuf),
          license: 'CC-BY-3.0',
          licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
          sourceUrl: 'https://opengameart.org/content/wind-loop',
          attribution: 'Wind by InspectorJ, loop by AntumDeluge, CC BY 3.0.',
        },
        {
          id: 'campfire',
          file: 'campfire.ogg',
          bytes: campfireBuf.length,
          sha256: sha256Hex(campfireBuf),
          license: 'CC0-1.0',
          licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          sourceUrl: 'https://freesound.org/s/558967/',
        },
      ],
    },
  };
}

test('manifest hợp lệ trả về OK', (t) => {
  const dir = createTempVersionDir(t, buildValidFixture());
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, true);
  assert.ok(outcome.results.length > 0);
  assert.ok(outcome.results.every((r) => r.status === 'OK'));
});

test('hash SHA-256 sai trả về FAIL', (t) => {
  const fixture = buildValidFixture();
  fixture.manifest.channels[0].sha256 = '0'.repeat(64);
  const dir = createTempVersionDir(t, fixture);
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, false);
  assert.ok(outcome.results.some((r) => r.status === 'FAIL' && r.check === 'rain:sha256'));
});

test('tên tệp chứa ../ trả về FAIL', (t) => {
  const fixture = buildValidFixture();
  fixture.manifest.channels[0].file = '../evil.ogg';
  const dir = createTempVersionDir(t, fixture);
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, false);
  assert.ok(outcome.results.some((r) => r.status === 'FAIL' && r.check === 'rain:file'));
});

test('giấy phép NC trả về FAIL', (t) => {
  const fixture = buildValidFixture();
  fixture.manifest.channels[2].license = 'CC-BY-NC-4.0';
  const dir = createTempVersionDir(t, fixture);
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, false);
  assert.ok(
    outcome.results.some(
      (r) => r.status === 'FAIL' && r.check === 'campfire:license' && r.detail.includes('NC/ND'),
    ),
  );
});

test('thiếu attribution cho CC-BY trả về FAIL', (t) => {
  const fixture = buildValidFixture();
  fixture.manifest.channels[1].attribution = '   ';
  const dir = createTempVersionDir(t, fixture);
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, false);
  assert.ok(outcome.results.some((r) => r.status === 'FAIL' && r.check === 'wind:attribution'));
});

test('tệp không phải Ogg/Opus trả về FAIL', (t) => {
  const fixture = buildValidFixture();
  const fakeMp3 = Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00not-ogg-opus-at-all');
  fixture.files['rain.ogg'] = fakeMp3;
  fixture.manifest.channels[0].bytes = fakeMp3.length;
  fixture.manifest.channels[0].sha256 = sha256Hex(fakeMp3);
  const dir = createTempVersionDir(t, fixture);
  const outcome = verifyAmbienceVersionDir(dir);
  assert.equal(outcome.ok, false);
  assert.ok(outcome.results.some((r) => r.status === 'FAIL' && r.check === 'rain:ogg-opus'));
});
