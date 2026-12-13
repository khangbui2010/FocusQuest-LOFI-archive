import express from 'express';
import multer from 'multer';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_PAGES_BASE_URL,
  LICENSE_MAP,
  MAX_TRACKS,
  addTrack,
  assertSafeChildPath,
  checkGitRemoteStatus,
  commitGitPaths,
  deleteTracks,
  findMissingLocalAudio,
  getGitDiffStat,
  getRepoPaths,
  inspectMp3Buffer,
  inspectSparseCheckoutConfig,
  isGitRepo,
  isValidCleanMp3Filename,
  pushGitChanges,
  readExistingState,
  reapplySparseCheckout,
} from './catalog-ops.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isAllowedHost(hostHeader, expectedPort) {
  if (typeof hostHeader !== 'string' || !hostHeader.trim()) return false;
  const host = hostHeader.trim().toLowerCase();
  if (!expectedPort) return false;
  const allowed = new Set([
    `127.0.0.1:${expectedPort}`,
    `localhost:${expectedPort}`,
  ]);
  if (Number(expectedPort) === 80) {
    allowed.add('127.0.0.1');
    allowed.add('localhost');
  }
  return allowed.has(host);
}

function isAllowedOrigin(originHeader, expectedPort) {
  if (originHeader === undefined) return true;
  if (typeof originHeader !== 'string' || !expectedPort) return false;
  const origin = originHeader.trim().toLowerCase();
  const allowed = new Set([
    `http://127.0.0.1:${expectedPort}`,
    `http://localhost:${expectedPort}`,
  ]);
  if (Number(expectedPort) === 80) {
    allowed.add('http://127.0.0.1');
    allowed.add('http://localhost');
  }
  return allowed.has(origin);
}

export function createUploaderApp(options = {}) {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const maxUploadBytes = Number(options.maxUploadBytes) > 0
    ? Number(options.maxUploadBytes)
    : DEFAULT_MAX_UPLOAD_BYTES;
  const pagesBaseUrl = options.pagesBaseUrl || process.env.PAGES_BASE_URL || DEFAULT_PAGES_BASE_URL;
  const sessionToken = options.sessionToken || randomBytes(32).toString('hex');
  const getPort = typeof options.getPort === 'function'
    ? options.getPort
    : () => options.expectedPort;

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const boundPort = getPort();
    if (!isAllowedHost(req.headers.host, boundPort)) {
      return res.status(403).json({ error: 'Host header không hợp lệ.' });
    }
    if (!isAllowedOrigin(req.headers.origin, boundPort)) {
      return res.status(403).json({ error: 'Origin header không hợp lệ.' });
    }
    const secFetchSite = req.headers['sec-fetch-site'];
    if (
      typeof secFetchSite === 'string' &&
      !['same-origin', 'none'].includes(secFetchSite.toLowerCase())
    ) {
      return res.status(403).json({ error: 'Yêu cầu cross-site bị từ chối.' });
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
      fields: 30,
    },
  });

  function requireSessionToken(req, res, next) {
    const provided = req.get('X-Session-Token');
    if (!constantTimeEquals(provided, sessionToken)) {
      return res.status(403).json({ error: 'Thiếu hoặc sai token phiên.' });
    }
    next();
  }

  app.get('/', (req, res) => {
    const htmlPath = join(PUBLIC_DIR, 'index.html');
    const rawHtml = readFileSync(htmlPath, 'utf8');
    const configJson = JSON.stringify({
      token: sessionToken,
      maxUploadBytes,
      maxTracks: MAX_TRACKS,
      pagesBaseUrl,
    }).replace(/</g, '\\u003c');
    const rendered = rawHtml.replace(
      '__UPLOADER_CONFIG__',
      () => configJson,
    );
    res.type('html').send(rendered);
  });

  app.get('/app.js', (req, res) => {
    res.type('application/javascript').sendFile(join(PUBLIC_DIR, 'app.js'));
  });

  app.get('/styles.css', (req, res) => {
    res.type('text/css').sendFile(join(PUBLIC_DIR, 'styles.css'));
  });

  app.get('/api/catalog', async (req, res) => {
    const { catalog, enrichedTracks } = readExistingState(rootDir, { pagesBaseUrl });
    const missingLocalAudio = findMissingLocalAudio(rootDir);
    const gitAvailable = await isGitRepo(rootDir);
    const sparseSafety = await inspectSparseCheckoutConfig(rootDir);
    const gitRemote = req.query.fetch === '1'
      ? await checkGitRemoteStatus(rootDir, { fetch: true })
      : await checkGitRemoteStatus(rootDir, { fetch: false });

    res.json({
      schemaVersion: catalog.schemaVersion,
      updatedAt: catalog.updatedAt,
      tracks: enrichedTracks,
      maxTracks: MAX_TRACKS,
      maxUploadBytes,
      pagesBaseUrl,
      missingLocalAudio,
      licenseMap: LICENSE_MAP,
      gitAvailable,
      sparseSafety,
      gitRemote,
    });
  });

  app.get('/api/audio/:file', (req, res) => {
    const file = req.params.file;
    if (!isValidCleanMp3Filename(file)) {
      return res.status(400).json({ error: 'Tên tệp âm thanh không hợp lệ.' });
    }
    const { tracksDir } = getRepoPaths(rootDir);
    let safePath;
    try {
      safePath = assertSafeChildPath(tracksDir, file);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!existsSync(safePath)) {
      return res.status(404).json({ error: 'Không tìm thấy tệp âm thanh cục bộ.' });
    }
    res.type('audio/mpeg').sendFile(safePath);
  });

  app.post('/api/inspect', requireSessionToken, upload.single('audio'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Vui lòng chọn tệp .mp3.' });
    }
    try {
      const result = await inspectMp3Buffer(req.file.buffer, req.file.originalname, {
        rootDir,
        maxUploadBytes,
        pagesBaseUrl,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/tracks', requireSessionToken, upload.single('audio'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Vui lòng đính kèm tệp .mp3.' });
    }
    try {
      const gitPreflight = await checkGitRemoteStatus(rootDir, { fetch: true });
      const result = await addTrack({
        rootDir,
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        fields: req.body || {},
        maxUploadBytes,
      });
      const gitInfo = await getGitDiffStat(rootDir, {
        addPaths: result.addPaths,
        removePaths: result.removePaths,
      });
      res.status(201).json({
        ...result,
        gitPreflight,
        git: gitInfo,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({
        error: err.message,
        fieldErrors: err.fieldErrors || null,
        duplicateArtistTitle: err.duplicateArtistTitle || null,
      });
    }
  });

  app.post('/api/tracks/delete', requireSessionToken, async (req, res) => {
    const ids = req.body?.ids;
    const confirmAllText = req.body?.confirmAllText;
    const { existingMeta } = readExistingState(rootDir, { pagesBaseUrl });

    if (
      Array.isArray(ids) &&
      existingMeta.length > 0 &&
      ids.length === existingMeta.length &&
      existingMeta.every((m) => ids.includes(m.id)) &&
      confirmAllText !== 'XOA'
    ) {
      return res.status(400).json({
        error: 'Xóa tất cả bài hát yêu cầu nhập đúng cụm xác nhận "XOA".',
      });
    }

    try {
      const gitPreflight = await checkGitRemoteStatus(rootDir, { fetch: true });
      const result = await deleteTracks({ rootDir, ids });
      const gitInfo = await getGitDiffStat(rootDir, {
        addPaths: result.addPaths,
        removePaths: result.removePaths,
      });
      res.json({
        ...result,
        gitPreflight,
        git: gitInfo,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/git/commit', requireSessionToken, async (req, res) => {
    try {
      const result = await commitGitPaths(rootDir, {
        addPaths: req.body?.addPaths || [],
        removePaths: req.body?.removePaths || [],
        paths: req.body?.paths || [],
        message: req.body?.message,
      });
      res.json(result);
    } catch (err) {
      res.status(err.statusCode || 500).json({
        error: err.message,
        rawOutput: err.rawOutput || err.message,
      });
    }
  });

  app.post('/api/git/push', requireSessionToken, async (req, res) => {
    try {
      const result = await pushGitChanges(rootDir);
      res.json(result);
    } catch (err) {
      res.status(err.statusCode || 500).json({
        error: err.message,
        rawOutput: err.rawOutput || err.message,
      });
    }
  });

  app.post('/api/git/reapply', requireSessionToken, async (req, res) => {
    try {
      const result = await reapplySparseCheckout(rootDir);
      res.json(result);
    } catch (err) {
      res.status(err.statusCode || 500).json({
        error: err.message,
        rawOutput: err.rawOutput || err.message,
      });
    }
  });

  app.use((err, req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        const maxMb = Math.round((maxUploadBytes / (1024 * 1024)) * 10) / 10;
        return res.status(413).json({ error: `Tệp vượt quá giới hạn tối đa ${maxMb} MB.` });
      }
      return res.status(400).json({ error: `Lỗi tải tệp: ${err.message}` });
    }
    res.status(err.statusCode || 500).json({ error: err.message || 'Lỗi máy chủ cục bộ.' });
  });

  return { app, sessionToken, rootDir, maxUploadBytes, pagesBaseUrl };
}

export async function startUploaderServer(options = {}) {
  const host = options.host ?? '127.0.0.1';
  if (host !== '127.0.0.1') {
    throw new Error(`Bảo mật: máy chủ uploader chỉ được phép bind 127.0.0.1 (nhận được: ${host}).`);
  }
  const port = options.port !== undefined ? Number(options.port) : 4173;
  let boundPort = port;

  const { app, sessionToken, rootDir, maxUploadBytes, pagesBaseUrl } = createUploaderApp({
    ...options,
    getPort: () => boundPort,
  });

  const server = await new Promise((resolveStart, rejectStart) => {
    const srv = app.listen(port, '127.0.0.1', () => {
      const addr = srv.address();
      boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolveStart(srv);
    });
    srv.on('error', rejectStart);
  });

  return {
    app,
    server,
    port: boundPort,
    host: '127.0.0.1',
    url: `http://127.0.0.1:${boundPort}`,
    sessionToken,
    rootDir,
    maxUploadBytes,
    pagesBaseUrl,
    close: () =>
      new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      }),
  };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url));

if (isDirectRun) {
  const port = Number(process.env.UPLOADER_PORT || process.env.PORT || 4173);
  const maxMb = Number(process.env.UPLOADER_MAX_MB || 30);
  const maxUploadBytes = Number.isFinite(maxMb) && maxMb > 0
    ? Math.round(maxMb * 1024 * 1024)
    : DEFAULT_MAX_UPLOAD_BYTES;
  const rootDir = process.cwd();

  startUploaderServer({ rootDir, port, host: '127.0.0.1', maxUploadBytes })
    .then(({ url }) => {
      console.log(`FocusQuest LOFI Archive Uploader đang chạy tại ${url}`);
      console.log('Nhấn Ctrl+C để dừng.');
    })
    .catch((err) => {
      console.error('Không thể khởi động uploader:', err.message);
      process.exit(1);
    });
}
