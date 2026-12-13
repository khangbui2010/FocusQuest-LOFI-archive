import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCatalog } from '../../../scripts/build-catalog.mjs';
import {
  LICENSE_MAP,
  addTrack,
  assertSafeChildPath,
  buildAddGitCommands,
  buildAttributionSuggestion,
  buildDeleteGitCommands,
  buildReapplyGitCommands,
  buildSparseInitCommands,
  checkGitRemoteStatus,
  commitGitPaths,
  deleteTracks,
  evaluateSparseTracksSafety,
  findDuplicateContent,
  findMissingLocalAudio,
  generateTargetFilename,
  generateUniqueId,
  inspectMp3Buffer,
  parseGitStatusPorcelain,
  parseSparseCheckoutList,
  reapplySparseCheckout,
  slugify,
  validateCommitStatusSafety,
  validateReapplySafety,
  validateTrackSubmission,
} from '../catalog-ops.mjs';
import { startUploaderServer } from '../server.mjs';

function makeSynchsafeSize(n) {
  return Buffer.from([
    (n >> 21) & 0x7f,
    (n >> 14) & 0x7f,
    (n >> 7) & 0x7f,
    n & 0x7f,
  ]);
}

function makeId3TextFrame(frameId, text) {
  const payload = Buffer.concat([Buffer.from([0x03]), Buffer.from(text, 'utf8')]);
  const header = Buffer.alloc(10);
  header.write(frameId, 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function makeId3UrlFrame(frameId, url) {
  const payload = Buffer.from(url, 'latin1');
  const header = Buffer.alloc(10);
  header.write(frameId, 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function makeSyntheticMp3({
  frames = 38,
  title = '',
  artist = '',
  album = '',
  woas = '',
  tcop = '',
  seedByte = 0,
} = {}) {
  const frameBufs = [];
  for (let i = 0; i < frames; i += 1) {
    const f = Buffer.alloc(417, 0);
    f[0] = 0xff;
    f[1] = 0xfb;
    f[2] = 0x90;
    f[3] = 0x00;
    f[40] = seedByte & 0xff;
    f[41] = i & 0xff;
    frameBufs.push(f);
  }
  const audio = Buffer.concat(frameBufs);

  const id3Frames = [];
  if (title) id3Frames.push(makeId3TextFrame('TIT2', title));
  if (artist) id3Frames.push(makeId3TextFrame('TPE1', artist));
  if (album) id3Frames.push(makeId3TextFrame('TALB', album));
  if (woas) id3Frames.push(makeId3UrlFrame('WOAS', woas));
  if (tcop) id3Frames.push(makeId3TextFrame('TCOP', tcop));

  if (id3Frames.length === 0) return audio;

  const body = Buffer.concat(id3Frames);
  const id3Header = Buffer.concat([
    Buffer.from('ID3', 'ascii'),
    Buffer.from([0x03, 0x00, 0x00]),
    makeSynchsafeSize(body.length),
  ]);
  return Buffer.concat([id3Header, body, audio]);
}

function createFixtureRepo({ withMp3 = true, empty = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'fq-uploader-fix-'));
  mkdirSync(join(root, 'docs', 'meta'), { recursive: true });
  mkdirSync(join(root, 'docs', 'tracks'), { recursive: true });

  if (!empty) {
    const mp3One = makeSyntheticMp3({ frames: 39, seedByte: 11 });
    const h1 = createHash('sha256').update(mp3One).digest('hex').slice(0, 8);
    const file1 = `alpha-artist-one_${h1}.mp3`;
    if (withMp3) writeFileSync(join(root, 'docs', 'tracks', file1), mp3One);
    writeFileSync(
      join(root, 'docs', 'meta', 'alpha-artist-one.json'),
      JSON.stringify(
        {
          id: 'alpha-artist-one',
          title: 'One',
          artist: 'Alpha Artist',
          album: 'Debut',
          durationSec: 1,
          file: file1,
          license: 'CC-BY-4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          sourceUrl: 'https://example.com/one',
          modified: false,
          order: 1,
          attribution: '"One" by Alpha Artist',
        },
        null,
        2,
      ) + '\n',
    );

    const mp3Two = makeSyntheticMp3({ frames: 40, seedByte: 22 });
    const h2 = createHash('sha256').update(mp3Two).digest('hex').slice(0, 8);
    const file2 = `beta-artist-two_${h2}.mp3`;
    if (withMp3) writeFileSync(join(root, 'docs', 'tracks', file2), mp3Two);
    writeFileSync(
      join(root, 'docs', 'meta', 'beta-artist-two.json'),
      JSON.stringify(
        {
          id: 'beta-artist-two',
          title: 'Two',
          artist: 'Beta Artist',
          durationSec: 1,
          file: file2,
          license: 'CC0-1.0',
          licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          sourceUrl: 'https://example.com/two',
          modified: false,
          order: 2,
        },
        null,
        2,
      ) + '\n',
    );

    buildCatalog({ rootDir: root, skipFileCheck: !withMp3, quiet: true });
    return { root, mp3One, mp3Two, file1, file2, h1, h2 };
  }

  buildCatalog({ rootDir: root, skipFileCheck: true, quiet: true });
  return { root };
}

function sendRawHttp({ port, method = 'GET', path = '/', headers = {}, body = null }) {
  return new Promise((resolveReq, rejectReq) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolveReq({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', rejectReq);
    if (body) req.write(body);
    req.end();
  });
}

test('slugify, id generation, target filename, and Vietnamese/malicious input handling', () => {
  assert.equal(slugify('Đêm Khuya ở Hà Nội!'), 'dem-khuya-o-ha-noi');
  assert.equal(slugify('../../etc/passwd?foo=bar'), 'etc-passwd-foo-bar');
  assert.equal(slugify('___!!!___'), 'track');

  const existing = new Set(['nghe-si-bai-hat', 'nghe-si-bai-hat-2']);
  assert.equal(generateUniqueId('Nghệ Sĩ', 'Bài Hát', existing), 'nghe-si-bai-hat-3');

  const file = generateTargetFilename('Nghệ Sĩ', '../../Bài Hát?v=1', 'a1b2c3d4');
  assert.equal(file, 'nghe-si-bai-hat-v-1_a1b2c3d4.mp3');
  assert.ok(!file.includes('..') && !file.includes('/') && !file.includes('\\'));
  assert.ok(file.length <= 200);
});

test('metadata extraction reads ID3 tags and handles missing tags gracefully', async () => {
  const { root } = createFixtureRepo({ withMp3: true });
  try {
    const mp3WithTags = makeSyntheticMp3({
      frames: 45,
      title: 'Night Walk',
      artist: 'Lofi Maker',
      album: 'Moonlight',
      woas: 'https://example.com/track/night-walk',
      tcop: 'CC BY 4.0',
      seedByte: 77,
    });
    const info = await inspectMp3Buffer(mp3WithTags, 'song.mp3', { rootDir: root });
    assert.equal(info.title, 'Night Walk');
    assert.equal(info.artist, 'Lofi Maker');
    assert.equal(info.album, 'Moonlight');
    assert.equal(typeof info.durationSec, 'number');
    assert.ok(info.sourceHints.some((h) => h.url === 'https://example.com/track/night-walk'));

    const bareMp3 = makeSyntheticMp3({ frames: 38, seedByte: 88 });
    const bareInfo = await inspectMp3Buffer(bareMp3, 'bare.mp3', { rootDir: root });
    assert.equal(bareInfo.title, '');
    assert.equal(bareInfo.artist, '');
    assert.equal(bareInfo.album, '');
    assert.equal(typeof bareInfo.durationSec, 'number');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('license mapping and validation rules match extension constraints', () => {
  assert.equal(
    LICENSE_MAP['CC0-1.0'].url,
    'https://creativecommons.org/publicdomain/zero/1.0/',
  );
  assert.equal(LICENSE_MAP['CC-BY-4.0'].url, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(LICENSE_MAP['CC-BY-3.0'].url, 'https://creativecommons.org/licenses/by/3.0/');
  assert.equal(
    LICENSE_MAP['CC-BY-SA-3.0'].url,
    'https://creativecommons.org/licenses/by-sa/3.0/',
  );
  assert.equal(
    LICENSE_MAP['CC-BY-SA-4.0'].url,
    'https://creativecommons.org/licenses/by-sa/4.0/',
  );

  const attr = buildAttributionSuggestion({
    title: 'Tea Time',
    artist: 'Cat',
    license: 'CC-BY-4.0',
    sourceUrl: 'https://example.com/tea',
  });
  assert.match(attr, /"Tea Time" by Cat, licensed under CC BY 4\.0/);

  const ok0 = validateTrackSubmission(
    {
      title: 'Zero',
      artist: 'Artist',
      durationSec: 0,
      license: 'CC0-1.0',
      sourceUrl: 'https://example.com',
      attribution: '',
    },
    { existingMeta: [], existingTracks: [], hash8: '12345678' },
  );
  assert.equal(ok0.valid, true);

  const okMax = validateTrackSubmission(
    {
      title: 'A'.repeat(200),
      artist: 'B'.repeat(200),
      album: 'C'.repeat(200),
      durationSec: 86400,
      license: 'CC-BY-3.0',
      sourceUrl: 'https://example.com/' + 'x'.repeat(479),
      attribution: 'D'.repeat(500),
    },
    { existingMeta: [], existingTracks: [], hash8: '12345678' },
  );
  assert.equal(okMax.valid, true);

  const bad = validateTrackSubmission(
    {
      title: 'T'.repeat(201),
      artist: '',
      album: 'A'.repeat(201),
      durationSec: 86401,
      license: 'CC-BY-NC-4.0',
      sourceUrl: 'http://insecure.example.com',
      attribution: 'X'.repeat(501),
    },
    { existingMeta: [], existingTracks: [], hash8: '12345678' },
  );
  assert.equal(bad.valid, false);
  assert.ok(bad.fieldErrors.title);
  assert.ok(bad.fieldErrors.artist);
  assert.ok(bad.fieldErrors.album);
  assert.ok(bad.fieldErrors.durationSec);
  assert.ok(bad.fieldErrors.license);
  assert.ok(bad.fieldErrors.sourceUrl);
  assert.ok(bad.fieldErrors.attribution);

  const missingAttr = validateTrackSubmission(
    {
      title: 'Song',
      artist: 'Artist',
      durationSec: 100,
      license: 'CC-BY-4.0',
      sourceUrl: 'https://example.com',
      attribution: '',
    },
    { existingMeta: [], existingTracks: [], hash8: '12345678' },
  );
  assert.equal(missingAttr.valid, false);
  assert.ok(missingAttr.fieldErrors.attribution);

  const twoHundred = Array.from({ length: 200 }, (_, i) => ({
    id: `t-${i}`,
    artist: 'a',
    title: `${i}`,
  }));
  const overLimit = validateTrackSubmission(
    {
      title: 'Overflow',
      artist: 'Artist',
      durationSec: 10,
      license: 'CC0-1.0',
      sourceUrl: 'https://example.com',
    },
    { existingMeta: twoHundred, existingTracks: twoHundred, hash8: '12345678' },
  );
  assert.equal(overLimit.valid, false);
  assert.ok(overLimit.fieldErrors.catalog);

  const existingMeta = [{ id: 'a-b', artist: 'Cat', title: 'Nap', file: 'a-b_11111111.mp3' }];
  const dupWarn = validateTrackSubmission(
    {
      title: 'nap',
      artist: 'CAT',
      durationSec: 10,
      license: 'CC0-1.0',
      sourceUrl: 'https://example.com',
    },
    { existingMeta, existingTracks: existingMeta, hash8: '22222222' },
  );
  assert.equal(dupWarn.valid, false);
  assert.ok(dupWarn.fieldErrors.duplicateArtistTitle);

  const dupConfirmed = validateTrackSubmission(
    {
      title: 'nap',
      artist: 'CAT',
      durationSec: 10,
      license: 'CC0-1.0',
      sourceUrl: 'https://example.com',
      confirmDuplicateArtistTitle: true,
    },
    { existingMeta, existingTracks: existingMeta, hash8: '22222222' },
  );
  assert.equal(dupConfirmed.valid, true);
});

test('atomic add preserves existing records, appends at end, stores sha256 in meta, rolls back on error, and is build-idempotent', async () => {
  const { root, mp3One } = createFixtureRepo({ withMp3: true });
  try {
    const beforeTracksJson = JSON.parse(readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'));
    const newMp3 = makeSyntheticMp3({
      frames: 50,
      title: 'Sunset',
      artist: 'New Artist',
      seedByte: 99,
    });

    await assert.rejects(
      () =>
        addTrack({
          rootDir: root,
          buffer: newMp3,
          originalName: 'sunset.mp3',
          fields: {
            title: 'Sunset',
            artist: 'New Artist',
            license: 'CC-BY-4.0',
            sourceUrl: 'https://example.com/sunset',
            attribution: '"Sunset" by New Artist',
          },
          _testHooks: {
            beforeBuild: () => {
              throw new Error('simulated build crash');
            },
          },
        }),
      /simulated build crash/,
    );
    assert.equal(existsSync(join(root, 'docs', 'meta', 'new-artist-sunset.json')), false);
    const hNew = createHash('sha256').update(newMp3).digest('hex');
    assert.equal(
      existsSync(join(root, 'docs', 'tracks', `new-artist-sunset_${hNew.slice(0, 8)}.mp3`)),
      false,
    );
    assert.equal(
      readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'),
      JSON.stringify(beforeTracksJson, null, 2) + '\n',
    );

    await assert.rejects(
      () =>
        addTrack({
          rootDir: root,
          buffer: mp3One,
          originalName: 'dup.mp3',
          fields: {
            title: 'Copy',
            artist: 'Copycat',
            license: 'CC0-1.0',
            sourceUrl: 'https://example.com/copy',
          },
        }),
      /Dữ liệu bài hát không hợp lệ/,
    );

    const res = await addTrack({
      rootDir: root,
      buffer: newMp3,
      originalName: 'sunset.mp3',
      fields: {
        title: 'Sunset',
        artist: 'New Artist',
        license: 'CC-BY-4.0',
        sourceUrl: 'https://example.com/sunset',
        attribution: '"Sunset" by New Artist',
      },
    });
    assert.equal(res.meta.order, 3);
    assert.equal(res.meta.sha256, hNew);
    assert.equal(res.catalog.tracks.length, 3);
    assert.equal(res.catalog.tracks[2].id, 'new-artist-sunset');
    assert.deepStrictEqual(res.catalog.tracks[0], beforeTracksJson.tracks[0]);
    assert.deepStrictEqual(res.catalog.tracks[1], beforeTracksJson.tracks[1]);

    const jsonAfterAdd = readFileSync(join(root, 'docs', 'tracks.json'), 'utf8');
    const mdAfterAdd = readFileSync(join(root, 'docs', 'LICENSES.md'), 'utf8');
    buildCatalog({ rootDir: root, quiet: true });
    assert.equal(readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'), jsonAfterAdd);
    assert.equal(readFileSync(join(root, 'docs', 'LICENSES.md'), 'utf8'), mdAfterAdd);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('delete tracks removes meta+mp3, preserves JSON-before-unlink order, handles missing/failed unlinks, and supports empty catalog + re-add', async () => {
  const { root, file1, file2 } = createFixtureRepo({ withMp3: true });
  try {
    await assert.rejects(() => deleteTracks({ rootDir: root, ids: ['../escape'] }), /id không hợp lệ/);
    await assert.rejects(() => deleteTracks({ rootDir: root, ids: ['does-not-exist'] }), /Không tìm thấy/);

    const unrelatedPath = join(root, 'docs', 'tracks', 'unrelated-keep.mp3');
    writeFileSync(unrelatedPath, 'keep');

    let jsonSeenDuringUnlink = null;
    const delRes1 = await deleteTracks({
      rootDir: root,
      ids: ['alpha-artist-one'],
      _testHooks: {
        unlinkMp3: () => {
          jsonSeenDuringUnlink = JSON.parse(readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'));
          throw new Error('EACCES mock');
        },
      },
    });
    assert.equal(jsonSeenDuringUnlink.tracks.length, 1);
    assert.equal(jsonSeenDuringUnlink.tracks[0].id, 'beta-artist-two');
    assert.equal(delRes1.leftoverAudioFiles.length, 1);
    assert.equal(delRes1.leftoverAudioFiles[0].file, file1);
    assert.equal(existsSync(join(root, 'docs', 'meta', 'alpha-artist-one.json')), false);

    rmSync(join(root, 'docs', 'tracks', file2));
    const delRes2 = await deleteTracks({ rootDir: root, ids: ['beta-artist-two'] });
    assert.deepStrictEqual(delRes2.missingAudioFiles, [file2]);
    assert.deepStrictEqual(delRes2.catalog.tracks, []);
    assert.equal(existsSync(join(root, 'docs', 'meta', 'beta-artist-two.json')), false);
    assert.equal(existsSync(unrelatedPath), true);

    const emptyJson = readFileSync(join(root, 'docs', 'tracks.json'), 'utf8');
    const emptyMd = readFileSync(join(root, 'docs', 'LICENSES.md'), 'utf8');
    buildCatalog({ rootDir: root, quiet: true });
    assert.equal(readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'), emptyJson);
    assert.equal(readFileSync(join(root, 'docs', 'LICENSES.md'), 'utf8'), emptyMd);

    const freshMp3 = makeSyntheticMp3({
      frames: 42,
      title: 'Fresh Start',
      artist: 'Solo',
      seedByte: 5,
    });
    const addRes = await addTrack({
      rootDir: root,
      buffer: freshMp3,
      originalName: 'fresh.mp3',
      fields: {
        title: 'Fresh Start',
        artist: 'Solo',
        license: 'CC0-1.0',
        sourceUrl: 'https://example.com/fresh',
      },
    });
    assert.equal(addRes.meta.order, 1);
    assert.equal(addRes.catalog.tracks.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('partial-clone fixture without MP3s: Pages URLs, 8-char hash duplicate detection, missing-MP3 warning, and safe delete', async () => {
  const { root, mp3One, file1, h1 } = createFixtureRepo({ withMp3: false });
  try {
    const missing = findMissingLocalAudio(root);
    assert.equal(missing.length, 2);

    const sha1 = createHash('sha256').update(mp3One).digest('hex');
    const dup = findDuplicateContent(root, sha1, h1);
    assert.ok(dup);
    assert.equal(dup.matchType, 'hash8');
    assert.equal(dup.file, file1);

    const del = await deleteTracks({ rootDir: root, ids: ['alpha-artist-one'] });
    assert.deepStrictEqual(del.missingAudioFiles, [file1]);
    assert.equal(del.catalog.tracks.length, 1);
    assert.equal(existsSync(join(root, 'docs', 'meta', 'alpha-artist-one.json')), false);

    const jsonSnap = readFileSync(join(root, 'docs', 'tracks.json'), 'utf8');
    buildCatalog({ rootDir: root, skipFileCheck: true, quiet: true });
    assert.equal(readFileSync(join(root, 'docs', 'tracks.json'), 'utf8'), jsonSnap);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('HTTP server security: binds 127.0.0.1 only, blocks bad Host/Origin/token, rejects non-MP3/traversal, and serves catalog Pages URLs', async () => {
  const { root } = createFixtureRepo({ withMp3: false });
  await assert.rejects(
    () => startUploaderServer({ rootDir: root, port: 0, host: '0.0.0.0' }),
    /127\.0\.0\.1/,
  );

  const srv = await startUploaderServer({ rootDir: root, port: 0, host: '127.0.0.1' });
  try {
    assert.equal(srv.host, '127.0.0.1');

    const catRes = await sendRawHttp({
      port: srv.port,
      path: '/api/catalog',
      headers: { Host: `127.0.0.1:${srv.port}` },
    });
    assert.equal(catRes.status, 200);
    const catJson = JSON.parse(catRes.body);
    assert.equal(catJson.tracks.length, 2);
    assert.equal(catJson.tracks[0].localExists, false);
    assert.match(
      catJson.tracks[0].pagesAudioUrl,
      /^https:\/\/khangbui2010\.github\.io\/FocusQuest-LOFI-archive\/tracks\//,
    );
    assert.equal(catJson.missingLocalAudio.length, 2);

    const badHost = await sendRawHttp({
      port: srv.port,
      path: '/api/catalog',
      headers: { Host: 'evil.com:4173' },
    });
    assert.equal(badHost.status, 403);

    const badOrigin = await sendRawHttp({
      port: srv.port,
      path: '/api/catalog',
      headers: { Host: `127.0.0.1:${srv.port}`, Origin: 'https://evil.com' },
    });
    assert.equal(badOrigin.status, 403);

    const noToken = await sendRawHttp({
      port: srv.port,
      method: 'POST',
      path: '/api/tracks/delete',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: ['alpha-artist-one'] }),
    });
    assert.equal(noToken.status, 403);

    const trav = await sendRawHttp({
      port: srv.port,
      path: '/api/audio/..%2F..%2Fpackage.json',
      headers: { Host: `127.0.0.1:${srv.port}` },
    });
    assert.equal(trav.status, 400);
    assert.throws(() => assertSafeChildPath(join(root, 'docs', 'tracks'), '../evil.mp3'));

    const form = new FormData();
    form.append(
      'audio',
      new Blob([Buffer.from('\x89PNG\r\n\x1a\nfake')], { type: 'image/png' }),
      'fake.mp3',
    );
    const badMp3Res = await fetch(`${srv.url}/api/inspect`, {
      method: 'POST',
      headers: { 'X-Session-Token': srv.sessionToken },
      body: form,
    });
    assert.equal(badMp3Res.status, 400);

    const delFailRes = await fetch(`${srv.url}/api/tracks/delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': srv.sessionToken,
      },
      body: JSON.stringify({
        ids: ['alpha-artist-one', 'beta-artist-two'],
        confirmAllText: 'NO',
      }),
    });
    assert.equal(delFailRes.status, 400);

    const delAllRes = await fetch(`${srv.url}/api/tracks/delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': srv.sessionToken,
      },
      body: JSON.stringify({
        ids: ['alpha-artist-one', 'beta-artist-two'],
        confirmAllText: 'XOA',
      }),
    });
    assert.equal(delAllRes.status, 200);
    const delAllJson = await delAllRes.json();
    assert.deepStrictEqual(delAllJson.catalog.tracks, []);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('git logic: command builders, sparse-checkout list parsing, status D-mp3 safety gate, and reapply clean-tree gate (no temp git repo)', async () => {
  // 1. Command builders
  assert.deepStrictEqual(
    buildAddGitCommands({
      addPaths: [
        'docs/tracks/new_12345678.mp3',
        'docs/meta/new.json',
        'docs/tracks.json',
        'docs/LICENSES.md',
      ],
      message: 'Add track: A - B (CC0-1.0)',
    }),
    [
      [
        'add',
        '--sparse',
        '--',
        'docs/tracks/new_12345678.mp3',
        'docs/meta/new.json',
        'docs/tracks.json',
        'docs/LICENSES.md',
      ],
      [
        'commit',
        '-m',
        'Add track: A - B (CC0-1.0)',
        '--',
        'docs/tracks/new_12345678.mp3',
        'docs/meta/new.json',
        'docs/tracks.json',
        'docs/LICENSES.md',
      ],
    ],
  );

  assert.deepStrictEqual(
    buildDeleteGitCommands({
      removePaths: ['docs/tracks/old_11112222.mp3', 'docs/meta/old.json'],
      addPaths: ['docs/tracks.json', 'docs/LICENSES.md'],
      message: 'Remove track(s): Old',
    }),
    [
      [
        'rm',
        '--sparse',
        '--ignore-unmatch',
        '-f',
        '--',
        'docs/tracks/old_11112222.mp3',
        'docs/meta/old.json',
      ],
      ['add', '--sparse', '--', 'docs/tracks.json', 'docs/LICENSES.md'],
      [
        'commit',
        '-m',
        'Remove track(s): Old',
        '--',
        'docs/tracks.json',
        'docs/LICENSES.md',
        'docs/tracks/old_11112222.mp3',
        'docs/meta/old.json',
      ],
    ],
  );

  assert.deepStrictEqual(buildReapplyGitCommands(), [['sparse-checkout', 'reapply']]);
  assert.deepStrictEqual(buildSparseInitCommands(), [
    ['sparse-checkout', 'set', '--no-cone', '/*', '!/docs/tracks/*.mp3'],
  ]);

  // 2. Sparse-checkout list parsing & safety evaluation
  const goodPatterns = parseSparseCheckoutList('/*\n!/docs/tracks/*.mp3\n');
  assert.equal(evaluateSparseTracksSafety({ sparseEnabled: true, sparsePatterns: goodPatterns }).allowed, true);

  const goodCone = parseSparseCheckoutList('docs/meta\nscripts\ntools\n');
  assert.equal(evaluateSparseTracksSafety({ sparseEnabled: true, sparsePatterns: goodCone }).allowed, true);

  const badNoExcl = parseSparseCheckoutList('/*\n');
  assert.equal(evaluateSparseTracksSafety({ sparseEnabled: true, sparsePatterns: badNoExcl }).allowed, false);

  const badReinclusion = parseSparseCheckoutList('/*\n!/docs/tracks/*.mp3\n/docs/tracks/\n');
  assert.equal(evaluateSparseTracksSafety({ sparseEnabled: true, sparsePatterns: badReinclusion }).allowed, false);

  const badCone = parseSparseCheckoutList('docs\nscripts\n');
  assert.equal(evaluateSparseTracksSafety({ sparseEnabled: true, sparsePatterns: badCone }).allowed, false);

  // 3. git status --porcelain parsing & D-state MP3 safety gate
  const cleanStatus = parseGitStatusPorcelain('');
  assert.equal(cleanStatus.isClean, true);

  const statusWithUnexpectedD = ' M docs/tracks.json\n D docs/tracks/manual-deleted_aaaaaaaa.mp3\n';
  const parsedUnexpected = parseGitStatusPorcelain(statusWithUnexpectedD);
  assert.equal(parsedUnexpected.isClean, false);
  assert.deepStrictEqual(parsedUnexpected.deletedMp3Paths, ['docs/tracks/manual-deleted_aaaaaaaa.mp3']);

  const blockUnexpectedD = validateCommitStatusSafety(statusWithUnexpectedD, []);
  assert.equal(blockUnexpectedD.allowed, false);
  assert.deepStrictEqual(blockUnexpectedD.unexpectedDeletedMp3s, ['docs/tracks/manual-deleted_aaaaaaaa.mp3']);

  const allowToolDeleted = validateCommitStatusSafety(
    'D  docs/tracks/tool-deleted_bbbbbbbb.mp3\nM  docs/tracks.json\n',
    ['docs/tracks/tool-deleted_bbbbbbbb.mp3'],
  );
  assert.equal(allowToolDeleted.allowed, true);

  // 4. Reapply safety gate: must be sparse-enabled, docs/tracks outside sparse, and clean tree
  assert.equal(
    validateReapplySafety({
      sparseSafety: { sparseEnabled: true, docsTracksOutsideSparse: true },
      statusOutput: ' M docs/tracks.json\n',
    }).allowed,
    false,
  );
  assert.equal(
    validateReapplySafety({
      sparseSafety: { sparseEnabled: true, docsTracksOutsideSparse: true },
      statusOutput: '',
    }).allowed,
    true,
  );

  // 5. Mock gitRunner tests: refuse write when docs/tracks/ not excluded in sparse mode
  const { root } = createFixtureRepo({ withMp3: false });
  try {
    const unsafeSparseRunner = async (args) => {
      if (args[0] === 'rev-parse') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'config') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'sparse-checkout' && args[1] === 'list') {
        return { stdout: '/*\n', stderr: '' };
      }
      throw new Error(`Unexpected git call: ${args.join(' ')}`);
    };

    const sampleMp3 = makeSyntheticMp3({ frames: 40, seedByte: 33 });
    await assert.rejects(
      () =>
        addTrack({
          rootDir: root,
          buffer: sampleMp3,
          originalName: 'test.mp3',
          fields: {
            title: 'Blocked',
            artist: 'Tester',
            license: 'CC0-1.0',
            sourceUrl: 'https://example.com',
          },
          gitRunner: unsafeSparseRunner,
        }),
      /Chốt an toàn: từ chối ghi/,
    );

    await assert.rejects(
      () =>
        deleteTracks({
          rootDir: root,
          ids: ['alpha-artist-one'],
          gitRunner: unsafeSparseRunner,
        }),
      /Chốt an toàn: từ chối ghi/,
    );

    // 6. Mock gitRunner: commit blocked when unexpected D mp3 in git status
    const unexpectedDRunner = async (args) => {
      if (args[0] === 'rev-parse') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'status') {
        return { stdout: ' D docs/tracks/stray_deadbeef.mp3\n', stderr: '' };
      }
      throw new Error(`Should not run commit: ${args.join(' ')}`);
    };

    await assert.rejects(
      () =>
        commitGitPaths(root, {
          addPaths: ['docs/tracks.json'],
          message: 'Add track: Test',
          gitRunner: unexpectedDRunner,
          skipDiskCheck: true,
        }),
      /trạng thái D/,
    );

    // 7. Mock gitRunner: commit succeeds and invokes exact sparse commands
    const recordedCmds = [];
    const safeRunner = async (args) => {
      recordedCmds.push(args);
      if (args[0] === 'rev-parse') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'status') return { stdout: 'M  docs/tracks.json\n', stderr: '' };
      return { stdout: 'ok\n', stderr: '' };
    };

    const commitRes = await commitGitPaths(root, {
      addPaths: ['docs/tracks.json', 'docs/LICENSES.md'],
      removePaths: ['docs/tracks/alpha.mp3', 'docs/meta/alpha.json'],
      message: 'Remove track(s): Alpha',
      gitRunner: safeRunner,
      skipDiskCheck: true,
    });
    assert.equal(commitRes.ok, true);
    assert.ok(recordedCmds.some((c) => c[0] === 'rm' && c.includes('--sparse')));
    assert.ok(recordedCmds.some((c) => c[0] === 'add' && c.includes('--sparse')));
    assert.ok(recordedCmds.some((c) => c[0] === 'commit'));

    // 8. Mock gitRunner: reapply blocked if dirty, succeeds if clean
    const dirtyReapplyRunner = async (args) => {
      if (args[0] === 'rev-parse') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'config') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'sparse-checkout' && args[1] === 'list') {
        return { stdout: '/*\n!/docs/tracks/*.mp3\n', stderr: '' };
      }
      if (args[0] === 'status') return { stdout: '?? stray.txt\n', stderr: '' };
      throw new Error(`Should not reapply: ${args.join(' ')}`);
    };
    await assert.rejects(
      () => reapplySparseCheckout(root, { gitRunner: dirtyReapplyRunner }),
      /working tree sạch/,
    );

    const reapplyCalls = [];
    const cleanReapplyRunner = async (args) => {
      reapplyCalls.push(args);
      if (args[0] === 'rev-parse') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'config') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'sparse-checkout' && args[1] === 'list') {
        return { stdout: '/*\n!/docs/tracks/*.mp3\n', stderr: '' };
      }
      if (args[0] === 'status') return { stdout: '', stderr: '' };
      return { stdout: '', stderr: '' };
    };
    const reapplyRes = await reapplySparseCheckout(root, { gitRunner: cleanReapplyRunner });
    assert.equal(reapplyRes.ok, true);
    assert.deepStrictEqual(reapplyCalls.at(-1), ['sparse-checkout', 'reapply']);

    // 9. Mock gitRunner: git fetch + behind-remote warning
    const behindRunner = async (args) => {
      if (args[0] === 'rev-parse' && args[1] === '--is-inside-work-tree') {
        return { stdout: 'true\n', stderr: '' };
      }
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') {
        return { stdout: 'origin/main\n', stderr: '' };
      }
      if (args[0] === 'fetch') return { stdout: '', stderr: '' };
      if (args[0] === 'rev-list') return { stdout: '0\t3\n', stderr: '' };
      return { stdout: '', stderr: '' };
    };
    const remoteRes = await checkGitRemoteStatus(root, { fetch: true, gitRunner: behindRunner });
    assert.equal(remoteRes.fetched, true);
    assert.equal(remoteRes.behindCount, 3);
    assert.match(remoteRes.warning, /đi sau remote \(origin\/main\) 3 commit/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
