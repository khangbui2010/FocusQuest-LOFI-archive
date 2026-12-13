(() => {
  const configEl = document.getElementById('uploader-config');
  const config = JSON.parse(configEl.textContent || '{}');
  const SESSION_TOKEN = config.token || '';
  const MAX_UPLOAD_BYTES = config.maxUploadBytes || 30 * 1024 * 1024;
  const MAX_TRACKS = config.maxTracks || 200;

  const LICENSE_INFO = {
    'CC0-1.0': { name: 'CC0 1.0 Universal', url: 'https://creativecommons.org/publicdomain/zero/1.0/', reqAttr: false },
    'CC-BY-4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', reqAttr: true },
    'CC-BY-3.0': { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/', reqAttr: true },
    'CC-BY-SA-3.0': { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/', reqAttr: true },
    'CC-BY-SA-4.0': { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', reqAttr: true },
  };

  const state = {
    catalog: { schemaVersion: 1, updatedAt: '', tracks: [] },
    gitAvailable: false,
    selectedFile: null,
    inspectData: null,
    fallbackDurationSec: null,
    localAudioUrl: null,
    attributionEdited: false,
    selectedIds: new Set(),
    pendingDeleteIds: [],
    pendingDeleteAll: false,
    lastAddPaths: [],
    lastRemovePaths: [],
    lastAffectedPaths: [],
    gitOpen: false,
  };

  // DOM refs
  const catalogSummary = document.getElementById('catalog-summary');
  const globalAlert = document.getElementById('global-alert');
  const partialCloneAlert = document.getElementById('partial-clone-alert');
  const remoteBehindAlert = document.getElementById('remote-behind-alert');
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabAdd = document.getElementById('tab-add');
  const tabLibrary = document.getElementById('tab-library');

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const pickFileBtn = document.getElementById('pick-file-btn');
  const uploadLimitHint = document.getElementById('upload-limit-hint');
  const filePreviewBox = document.getElementById('file-preview-box');
  const roOriginalFile = document.getElementById('ro-original-file');
  const roFileSize = document.getElementById('ro-file-size');
  const roSha256 = document.getElementById('ro-sha256');
  const localAudioPreview = document.getElementById('local-audio-preview');
  const sourceHintsBox = document.getElementById('source-hints-box');
  const duplicateShaBanner = document.getElementById('duplicate-sha-banner');
  const catalogLimitBanner = document.getElementById('catalog-limit-banner');

  const trackForm = document.getElementById('track-form');
  const inputTitle = document.getElementById('input-title');
  const inputArtist = document.getElementById('input-artist');
  const inputAlbum = document.getElementById('input-album');
  const inputLicense = document.getElementById('input-license');
  const roLicenseUrl = document.getElementById('ro-license-url');
  const inputSourceUrl = document.getElementById('input-source-url');
  const inputAttribution = document.getElementById('input-attribution');
  const attrReqBadge = document.getElementById('attr-req-badge');
  const regenAttrBtn = document.getElementById('regen-attr-btn');
  const inputModified = document.getElementById('input-modified');
  const roId = document.getElementById('ro-id');
  const roDuration = document.getElementById('ro-duration');
  const roTargetFile = document.getElementById('ro-target-file');
  const dupArtistTitleBox = document.getElementById('duplicate-artist-title-box');
  const dupArtistTitleMsg = document.getElementById('duplicate-artist-title-msg');
  const confirmDupCheckbox = document.getElementById('confirm-duplicate-artist-title');

  const libraryCountText = document.getElementById('library-count-text');
  const libraryTbody = document.getElementById('library-tbody');
  const libraryEmptyState = document.getElementById('library-empty-state');
  const selectAllCheckbox = document.getElementById('select-all-checkbox');
  const deleteSelectedBtn = document.getElementById('delete-selected-btn');
  const selectedCountSpan = document.getElementById('selected-count');
  const deleteAllBtn = document.getElementById('delete-all-btn');

  const gitPanel = document.getElementById('git-panel');
  const gitToggleBtn = document.getElementById('git-toggle-btn');
  const gitBody = document.getElementById('git-body');
  const gitAffectedList = document.getElementById('git-affected-list');
  const gitDiffStat = document.getElementById('git-diff-stat');
  const gitUnavailableNote = document.getElementById('git-unavailable-note');
  const gitCommitMsg = document.getElementById('git-commit-msg');
  const gitCommitBtn = document.getElementById('git-commit-btn');
  const gitPushBtn = document.getElementById('git-push-btn');
  const gitReapplyBtn = document.getElementById('git-reapply-btn');
  const gitOutput = document.getElementById('git-output');

  const reviewModal = document.getElementById('review-modal');
  const revMp3Path = document.getElementById('rev-mp3-path');
  const revMetaPath = document.getElementById('rev-meta-path');
  const revJsonPreview = document.getElementById('rev-json-preview');
  const revCancelBtn = document.getElementById('rev-cancel-btn');
  const revConfirmBtn = document.getElementById('rev-confirm-btn');

  const deleteModal = document.getElementById('delete-modal');
  const delSummaryText = document.getElementById('del-summary-text');
  const delFileList = document.getElementById('del-file-list');
  const delEmptyWarning = document.getElementById('del-empty-warning');
  const delConfirmAllBox = document.getElementById('del-confirm-all-box');
  const delConfirmInput = document.getElementById('del-confirm-input');
  const delCancelBtn = document.getElementById('del-cancel-btn');
  const delConfirmBtn = document.getElementById('del-confirm-btn');

  const pushModal = document.getElementById('push-modal');
  const pushCancelBtn = document.getElementById('push-cancel-btn');
  const pushConfirmBtn = document.getElementById('push-confirm-btn');

  function formatDuration(sec) {
    if (!Number.isFinite(sec)) return '—';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function slugify(input, maxLen = 80) {
    const raw = String(input || '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return raw.slice(0, maxLen).replace(/-+$/g, '') || 'track';
  }

  function isValidHttpsUrl(val) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed || trimmed.length > 500) return false;
    try {
      const u = new URL(trimmed);
      return u.protocol === 'https:' && Boolean(u.hostname);
    } catch {
      return false;
    }
  }

  function showAlert(msg, kind = 'ok') {
    if (!msg) {
      globalAlert.className = 'alert hidden';
      globalAlert.textContent = '';
      return;
    }
    globalAlert.className = `alert alert-${kind}`;
    globalAlert.textContent = msg;
  }

  function updateMissingLocalWarning(missingList) {
    if (!Array.isArray(missingList) || missingList.length === 0) {
      partialCloneAlert.classList.add('hidden');
      partialCloneAlert.textContent = '';
      return;
    }
    partialCloneAlert.textContent =
      `Lưu ý: Có ${missingList.length} tệp .mp3 trong danh mục không nằm trên đĩa cục bộ ` +
      `(chế độ clone một phần / sparse-checkout hoặc bị thiếu). Nghe thử bài cũ sẽ phát từ GitHub Pages và các tệp thiếu này sẽ không bị đưa vào commit.`;
    partialCloneAlert.classList.remove('hidden');
  }

  function updateRemoteWarning(remoteInfo) {
    if (!remoteInfo?.warning) {
      remoteBehindAlert.classList.add('hidden');
      remoteBehindAlert.textContent = '';
      return;
    }
    remoteBehindAlert.textContent = remoteInfo.warning;
    remoteBehindAlert.classList.remove('hidden');
  }

  function clearFieldErrors() {
    for (const el of document.querySelectorAll('.field-error')) {
      el.textContent = '';
    }
  }

  function setFieldError(key, msg) {
    const el = document.getElementById(`err-${key}`);
    if (el) el.textContent = msg || '';
  }

  function computeGeneratedId() {
    const title = inputTitle.value.trim();
    const artist = inputArtist.value.trim();
    if (!title || !artist) return '';
    const existingIds = new Set((state.catalog.tracks || []).map((t) => t.id));
    const base = slugify(`${artist} ${title}`, 74);
    if (!existingIds.has(base)) return base;
    let n = 2;
    while (existingIds.has(`${base}-${n}`)) n += 1;
    return `${base}-${n}`.slice(0, 80);
  }

  function computeTargetFilename() {
    if (!state.inspectData?.hash8) return '';
    const title = inputTitle.value.trim();
    const artist = inputArtist.value.trim();
    if (!title || !artist) return '';
    return `${slugify(`${artist} ${title}`, 180)}_${state.inspectData.hash8}.mp3`;
  }

  function getEffectiveDurationSec() {
    if (Number.isInteger(state.inspectData?.durationSec)) {
      return state.inspectData.durationSec;
    }
    if (Number.isInteger(state.fallbackDurationSec)) {
      return state.fallbackDurationSec;
    }
    return null;
  }

  function updateAttributionSuggestion(force = false) {
    const license = inputLicense.value;
    const info = LICENSE_INFO[license];
    roLicenseUrl.value = info ? info.url : '';
    attrReqBadge.classList.toggle('hidden', Boolean(license === 'CC0-1.0'));

    if (!force && state.attributionEdited) return;
    if (!info) {
      if (force) inputAttribution.value = '';
      return;
    }
    const title = inputTitle.value.trim() || '<Title>';
    const artist = inputArtist.value.trim() || '<Artist>';
    const sourceUrl = inputSourceUrl.value.trim() || '<sourceUrl>';
    inputAttribution.value = `"${title}" by ${artist}, licensed under ${info.name} (${info.url}). Source: ${sourceUrl}`;
  }

  function updateReadonlyPreview() {
    const id = computeGeneratedId();
    const targetFile = computeTargetFilename();
    const dur = getEffectiveDurationSec();

    roId.textContent = id || '—';
    roDuration.textContent = dur !== null ? `${dur} giây (${formatDuration(dur)})` : '—';
    roTargetFile.textContent = targetFile || '—';

    const artist = inputArtist.value.trim().toLowerCase();
    const title = inputTitle.value.trim().toLowerCase();
    const dup =
      artist &&
      title &&
      (state.catalog.tracks || []).find(
        (t) =>
          String(t.artist || '').trim().toLowerCase() === artist &&
          String(t.title || '').trim().toLowerCase() === title,
      );
    if (dup) {
      dupArtistTitleMsg.textContent = `Cảnh báo: Kho nhạc đã có bài "${dup.title}" của "${dup.artist}" (id: ${dup.id}).`;
      dupArtistTitleBox.classList.remove('hidden');
    } else {
      dupArtistTitleBox.classList.add('hidden');
      confirmDupCheckbox.checked = false;
    }
  }

  function validateFormClient() {
    clearFieldErrors();
    const errors = {};
    const tracks = state.catalog.tracks || [];
    if (tracks.length >= MAX_TRACKS) {
      catalogLimitBanner.textContent = `Kho nhạc đã đạt giới hạn tối đa ${MAX_TRACKS} bài.`;
      catalogLimitBanner.classList.remove('hidden');
      errors.catalog = true;
    } else {
      catalogLimitBanner.classList.add('hidden');
    }

    if (!state.selectedFile || !state.inspectData) {
      errors.file = 'Vui lòng chọn tệp .mp3 hợp lệ.';
    } else if (state.inspectData.duplicateFile) {
      errors.file = `Tệp trùng nội dung với: ${state.inspectData.duplicateFile.file}`;
    }

    const title = inputTitle.value.trim();
    const artist = inputArtist.value.trim();
    const album = inputAlbum.value.trim();
    const license = inputLicense.value;
    const sourceUrl = inputSourceUrl.value.trim();
    const attribution = inputAttribution.value.trim();
    const durationSec = getEffectiveDurationSec();

    if (!title) errors.title = 'Vui lòng nhập Title.';
    else if (title.length > 200) errors.title = 'Title tối đa 200 ký tự.';

    if (!artist) errors.artist = 'Vui lòng nhập Artist.';
    else if (artist.length > 200) errors.artist = 'Artist tối đa 200 ký tự.';

    if (album.length > 200) errors.album = 'Album tối đa 200 ký tự.';

    const info = LICENSE_INFO[license];
    if (!info) errors.license = 'Vui lòng chọn giấy phép.';

    if (!sourceUrl) errors.sourceUrl = 'Vui lòng nhập sourceUrl.';
    else if (sourceUrl.length > 500) errors.sourceUrl = 'sourceUrl tối đa 500 ký tự.';
    else if (!isValidHttpsUrl(sourceUrl)) errors.sourceUrl = 'sourceUrl phải là URL https:// hợp lệ.';

    if (attribution.length > 500) {
      errors.attribution = 'Attribution tối đa 500 ký tự.';
    } else if (info?.reqAttr && !attribution) {
      errors.attribution = `Giấy phép ${license} bắt buộc phải điền câu ghi công.`;
    }

    if (!Number.isInteger(durationSec) || durationSec < 0 || durationSec > 86400) {
      errors.durationSec = 'Không đọc được thời lượng hợp lệ (0–86400 giây).';
    }

    const id = computeGeneratedId();
    const targetFile = computeTargetFilename();
    if (title && artist && (!id || !/^[a-z0-9-]{1,80}$/.test(id))) {
      errors.id = 'id tự sinh không hợp lệ.';
    }
    if (state.inspectData && title && artist && (!targetFile || targetFile.length > 200)) {
      errors.file = 'Tên tệp đích vượt quá 200 ký tự hoặc không hợp lệ.';
    }

    if (!dupArtistTitleBox.classList.contains('hidden') && !confirmDupCheckbox.checked) {
      errors.duplicateArtistTitle = true;
    }

    for (const [k, v] of Object.entries(errors)) {
      if (typeof v === 'string') setFieldError(k, v);
    }

    return Object.keys(errors).length === 0;
  }

  async function refreshCatalog(withFetch = false) {
    const res = await fetch(withFetch ? '/api/catalog?fetch=1' : '/api/catalog');
    const data = await res.json();
    state.catalog = {
      schemaVersion: data.schemaVersion ?? 1,
      updatedAt: data.updatedAt || '',
      tracks: Array.isArray(data.tracks) ? data.tracks : [],
    };
    state.gitAvailable = Boolean(data.gitAvailable);

    const count = state.catalog.tracks.length;
    catalogSummary.textContent = `${count} / ${MAX_TRACKS} bài · updatedAt: ${state.catalog.updatedAt || '—'}`;
    if (count >= MAX_TRACKS) {
      catalogLimitBanner.textContent = `Kho nhạc đã đạt giới hạn tối đa ${MAX_TRACKS} bài.`;
      catalogLimitBanner.classList.remove('hidden');
    } else {
      catalogLimitBanner.classList.add('hidden');
    }

    updateMissingLocalWarning(data.missingLocalAudio);
    if (data.sparseSafety && !data.sparseSafety.allowed) {
      updateRemoteWarning({ warning: data.sparseSafety.reason });
    } else {
      updateRemoteWarning(data.gitRemote);
    }
    gitReapplyBtn.classList.toggle('hidden', !data.sparseSafety?.sparseEnabled);
    renderLibrary();
    updateReadonlyPreview();
  }

  function renderLibrary() {
    const tracks = state.catalog.tracks || [];
    libraryCountText.textContent = `${tracks.length} / ${MAX_TRACKS} bài`;

    const validIds = new Set(tracks.map((t) => t.id));
    for (const id of [...state.selectedIds]) {
      if (!validIds.has(id)) state.selectedIds.delete(id);
    }

    while (libraryTbody.firstChild) {
      libraryTbody.removeChild(libraryTbody.firstChild);
    }

    if (tracks.length === 0) {
      libraryEmptyState.classList.remove('hidden');
      selectAllCheckbox.checked = false;
      selectAllCheckbox.disabled = true;
      deleteAllBtn.disabled = true;
      updateSelectionButtons();
      return;
    }

    libraryEmptyState.classList.add('hidden');
    selectAllCheckbox.disabled = false;
    deleteAllBtn.disabled = false;

    for (const track of tracks) {
      const tr = document.createElement('tr');

      const tdCheck = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.selectedIds.has(track.id);
      cb.setAttribute('aria-label', `Chọn ${track.title || track.id}`);
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedIds.add(track.id);
        else state.selectedIds.delete(track.id);
        updateSelectionButtons();
      });
      tdCheck.appendChild(cb);
      tr.appendChild(tdCheck);

      const tdTitle = document.createElement('td');
      tdTitle.textContent = track.title || '';
      tr.appendChild(tdTitle);

      const tdArtist = document.createElement('td');
      tdArtist.textContent = track.artist || '';
      tr.appendChild(tdArtist);

      const tdLic = document.createElement('td');
      tdLic.textContent = track.license || '';
      tr.appendChild(tdLic);

      const tdDur = document.createElement('td');
      tdDur.textContent = formatDuration(track.durationSec);
      tr.appendChild(tdDur);

      const tdFile = document.createElement('td');
      const code = document.createElement('code');
      code.textContent = track.file || '';
      tdFile.appendChild(code);
      tr.appendChild(tdFile);

      const tdAudio = document.createElement('td');
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'none';
      if (track.localExists) {
        audio.src = `/api/audio/${encodeURIComponent(track.file || '')}`;
      } else if (isValidHttpsUrl(track.pagesAudioUrl)) {
        audio.src = track.pagesAudioUrl;
      }
      const srcNote = document.createElement('div');
      srcNote.className = 'muted';
      srcNote.textContent = track.localExists ? 'Nguồn: Tệp cục bộ' : 'Nguồn: GitHub Pages';
      tdAudio.append(audio, srcNote);
      tr.appendChild(tdAudio);

      libraryTbody.appendChild(tr);
    }

    updateSelectionButtons();
  }

  function updateSelectionButtons() {
    const tracks = state.catalog.tracks || [];
    const selectedCount = state.selectedIds.size;
    selectedCountSpan.textContent = String(selectedCount);
    deleteSelectedBtn.disabled = selectedCount === 0;
    selectAllCheckbox.checked = tracks.length > 0 && selectedCount === tracks.length;
  }

  function showGitPanel({ addPaths = [], removePaths = [], affectedPaths = [], git, defaultCommitMsg }) {
    state.lastAddPaths = addPaths;
    state.lastRemovePaths = removePaths;
    state.lastAffectedPaths = affectedPaths;
    gitPanel.classList.remove('hidden');
    gitBody.classList.add('hidden');
    state.gitOpen = false;
    gitToggleBtn.textContent = 'Mở bảng Git';

    while (gitAffectedList.firstChild) gitAffectedList.removeChild(gitAffectedList.firstChild);
    for (const p of state.lastAffectedPaths) {
      const li = document.createElement('li');
      const c = document.createElement('code');
      c.textContent = p;
      li.appendChild(c);
      gitAffectedList.appendChild(li);
    }

    const statParts = [git?.statusText, git?.diffStat].filter(Boolean);
    gitDiffStat.textContent = statParts.join('\n\n') || '(Chưa có git diff --stat)';
    gitCommitMsg.value = defaultCommitMsg || '';
    gitOutput.classList.add('hidden');
    gitOutput.textContent = '';
    gitPushBtn.disabled = true;

    if (!git?.gitAvailable) {
      gitUnavailableNote.textContent =
        'Thư mục hiện tại không có .git repository nên thao tác Git bị tắt.';
      gitUnavailableNote.classList.remove('hidden');
      gitCommitBtn.disabled = true;
    } else {
      gitUnavailableNote.classList.add('hidden');
      gitCommitBtn.disabled = false;
    }
  }

  async function handleFileSelected(file) {
    if (!file) return;
    showAlert('');
    clearFieldErrors();
    duplicateShaBanner.classList.add('hidden');
    sourceHintsBox.classList.add('hidden');

    if (!/\.mp3$/i.test(file.name)) {
      showAlert('Chỉ chấp nhận tệp có đuôi .mp3.', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      showAlert(`Tệp vượt quá giới hạn tối đa ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
      return;
    }

    state.selectedFile = file;
    state.inspectData = null;
    state.fallbackDurationSec = null;
    state.attributionEdited = false;

    if (state.localAudioUrl) {
      URL.revokeObjectURL(state.localAudioUrl);
    }
    state.localAudioUrl = URL.createObjectURL(file);
    localAudioPreview.src = state.localAudioUrl;
    roOriginalFile.textContent = file.name;
    roFileSize.textContent = `(${formatBytes(file.size)})`;
    roSha256.textContent = 'Đang tính...';
    filePreviewBox.classList.remove('hidden');

    const formData = new FormData();
    formData.append('audio', file);

    try {
      const res = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'X-Session-Token': SESSION_TOKEN },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        state.selectedFile = null;
        filePreviewBox.classList.add('hidden');
        showAlert(data.error || 'Không đọc được tệp MP3.', 'error');
        return;
      }

      state.inspectData = data;
      roSha256.textContent = data.sha256;

      inputTitle.value = data.title || '';
      inputArtist.value = data.artist || '';
      inputAlbum.value = data.album || '';

      while (sourceHintsBox.firstChild) sourceHintsBox.removeChild(sourceHintsBox.firstChild);
      if (Array.isArray(data.sourceHints) && data.sourceHints.length > 0) {
        const heading = document.createElement('strong');
        heading.textContent = 'URL tìm thấy trong thẻ ID3:';
        sourceHintsBox.appendChild(heading);
        for (const h of data.sourceHints) {
          if (!isValidHttpsUrl(h.url)) continue;
          const row = document.createElement('div');
          row.className = 'hint-item';
          const badge = document.createElement('code');
          badge.textContent = h.label;
          const link = document.createElement('a');
          link.href = h.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = h.url;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-small btn-secondary';
          btn.textContent = 'Dùng làm sourceUrl';
          btn.addEventListener('click', () => {
            inputSourceUrl.value = h.url;
            updateAttributionSuggestion(false);
            updateReadonlyPreview();
          });
          row.append(badge, link, btn);
          sourceHintsBox.appendChild(row);
        }
        if (sourceHintsBox.childElementCount > 1) {
          sourceHintsBox.classList.remove('hidden');
        }
      }

      if (data.duplicateFile) {
        duplicateShaBanner.textContent = `Cảnh báo: Nội dung MP3 trùng (${data.duplicateFile.matchType === 'hash8' ? 'tiền tố hash 8 ký tự' : 'SHA-256'}) với tệp đã có "${data.duplicateFile.file}" (${data.duplicateFile.artist || ''} - ${data.duplicateFile.title || ''}). Không thể thêm trùng.`;
        duplicateShaBanner.classList.remove('hidden');
      }

      updateAttributionSuggestion(false);
      updateReadonlyPreview();
    } catch (err) {
      showAlert(`Lỗi kiểm tra tệp: ${err.message}`, 'error');
    }
  }

  uploadLimitHint.textContent = `Giới hạn tối đa ${formatBytes(MAX_UPLOAD_BYTES)} · Chỉ nhận định dạng MP3`;

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      for (const b of tabBtns) {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      }
      tabAdd.classList.toggle('hidden', target !== 'add');
      tabAdd.classList.toggle('active', target === 'add');
      tabLibrary.classList.toggle('hidden', target !== 'library');
      tabLibrary.classList.toggle('active', target === 'library');
    });
  }

  pickFileBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files?.[0]) handleFileSelected(fileInput.files[0]);
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer?.files?.[0]) handleFileSelected(e.dataTransfer.files[0]);
  });

  localAudioPreview.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(localAudioPreview.duration) && localAudioPreview.duration >= 0) {
      state.fallbackDurationSec = Math.round(localAudioPreview.duration);
      updateReadonlyPreview();
    }
  });

  for (const el of [inputTitle, inputArtist, inputSourceUrl]) {
    el.addEventListener('input', () => {
      updateAttributionSuggestion(false);
      updateReadonlyPreview();
    });
  }

  inputLicense.addEventListener('change', () => {
    updateAttributionSuggestion(false);
    updateReadonlyPreview();
  });

  inputAttribution.addEventListener('input', () => {
    state.attributionEdited = true;
  });

  regenAttrBtn.addEventListener('click', () => {
    state.attributionEdited = false;
    updateAttributionSuggestion(true);
  });

  trackForm.addEventListener('submit', (e) => {
    e.preventDefault();
    showAlert('');
    if (!validateFormClient()) {
      showAlert('Vui lòng kiểm tra các lỗi được đánh dấu trên biểu mẫu.', 'error');
      return;
    }

    const id = computeGeneratedId();
    const targetFile = computeTargetFilename();
    const license = inputLicense.value;
    const licenseUrl = LICENSE_INFO[license].url;
    const title = inputTitle.value.trim();
    const artist = inputArtist.value.trim();
    const album = inputAlbum.value.trim();
    const sourceUrl = inputSourceUrl.value.trim();
    const attribution = inputAttribution.value.trim();
    const modified = inputModified.checked;
    const durationSec = getEffectiveDurationSec();

    const previewRecord = {
      id,
      title,
      artist,
      album,
      durationSec,
      file: targetFile,
      license,
      licenseUrl,
      sourceUrl,
      modified,
      ...(attribution ? { attribution } : {}),
    };

    revMp3Path.textContent = `docs/tracks/${targetFile}`;
    revMetaPath.textContent = `docs/meta/${id}.json`;
    revJsonPreview.textContent = JSON.stringify(previewRecord, null, 2);
    reviewModal.classList.remove('hidden');
  });

  revCancelBtn.addEventListener('click', () => reviewModal.classList.add('hidden'));

  revConfirmBtn.addEventListener('click', async () => {
    if (!state.selectedFile) return;
    revConfirmBtn.disabled = true;
    try {
      const formData = new FormData();
      formData.append('audio', state.selectedFile);
      formData.append('id', computeGeneratedId());
      formData.append('title', inputTitle.value.trim());
      formData.append('artist', inputArtist.value.trim());
      formData.append('album', inputAlbum.value.trim());
      formData.append('durationSec', String(getEffectiveDurationSec() ?? ''));
      formData.append('license', inputLicense.value);
      formData.append('sourceUrl', inputSourceUrl.value.trim());
      formData.append('attribution', inputAttribution.value.trim());
      formData.append('modified', String(inputModified.checked));
      formData.append('confirmDuplicateArtistTitle', String(confirmDupCheckbox.checked));

      const res = await fetch('/api/tracks', {
        method: 'POST',
        headers: { 'X-Session-Token': SESSION_TOKEN },
        body: formData,
      });
      const data = await res.json();
      reviewModal.classList.add('hidden');

      if (!res.ok) {
        if (data.fieldErrors) {
          for (const [k, msg] of Object.entries(data.fieldErrors)) {
            if (typeof msg === 'string') setFieldError(k, msg);
          }
        }
        showAlert(data.error || 'Ghi bài hát thất bại.', 'error');
        return;
      }

      showAlert(`Đã thêm thành công bài "${data.track.title}" (${data.track.file}).`, 'ok');
      updateRemoteWarning(data.gitPreflight);
      updateMissingLocalWarning(data.missingLocalAudio);
      showGitPanel({
        addPaths: data.addPaths,
        removePaths: data.removePaths,
        affectedPaths: data.affectedPaths,
        git: data.git,
        defaultCommitMsg: `Add track: ${data.track.artist} - ${data.track.title} (${data.track.license})`,
      });

      trackForm.reset();
      roLicenseUrl.value = '';
      state.selectedFile = null;
      state.inspectData = null;
      state.fallbackDurationSec = null;
      state.attributionEdited = false;
      fileInput.value = '';
      filePreviewBox.classList.add('hidden');
      dupArtistTitleBox.classList.add('hidden');
      duplicateShaBanner.classList.add('hidden');
      sourceHintsBox.classList.add('hidden');
      clearFieldErrors();

      await refreshCatalog(false);
    } catch (err) {
      reviewModal.classList.add('hidden');
      showAlert(`Lỗi khi ghi bài hát: ${err.message}`, 'error');
    } finally {
      revConfirmBtn.disabled = false;
    }
  });

  selectAllCheckbox.addEventListener('change', () => {
    const tracks = state.catalog.tracks || [];
    if (selectAllCheckbox.checked) {
      for (const t of tracks) state.selectedIds.add(t.id);
    } else {
      state.selectedIds.clear();
    }
    renderLibrary();
  });

  function openDeleteModal(ids, isAll) {
    const tracks = state.catalog.tracks || [];
    const targetTracks = tracks.filter((t) => ids.includes(t.id));
    if (targetTracks.length === 0) return;

    state.pendingDeleteIds = targetTracks.map((t) => t.id);
    state.pendingDeleteAll = isAll;

    delSummaryText.textContent = isAll
      ? `Bạn sắp xóa TẤT CẢ ${targetTracks.length} bài hát khỏi kho nhạc:`
      : `Bạn sắp xóa ${targetTracks.length} bài hát đã chọn:`;

    while (delFileList.firstChild) delFileList.removeChild(delFileList.firstChild);
    for (const t of targetTracks) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `${t.artist} — ${t.title} `;
      const code = document.createElement('code');
      code.textContent = `(${t.file})`;
      li.append(strong, code);
      delFileList.appendChild(li);
    }

    const willBeEmpty = targetTracks.length >= tracks.length;
    if (willBeEmpty) {
      delEmptyWarning.textContent =
        'Tiện ích Focus Quest sẽ thấy kho nhạc rỗng và cache catalog của nó còn tối đa 6 giờ';
      delEmptyWarning.classList.remove('hidden');
    } else {
      delEmptyWarning.classList.add('hidden');
    }

    if (isAll) {
      delConfirmAllBox.classList.remove('hidden');
      delConfirmInput.value = '';
      delConfirmBtn.disabled = true;
    } else {
      delConfirmAllBox.classList.add('hidden');
      delConfirmBtn.disabled = false;
    }

    deleteModal.classList.remove('hidden');
  }

  delConfirmInput.addEventListener('input', () => {
    if (state.pendingDeleteAll) {
      delConfirmBtn.disabled = delConfirmInput.value !== 'XOA';
    }
  });

  deleteSelectedBtn.addEventListener('click', () => {
    openDeleteModal([...state.selectedIds], false);
  });

  deleteAllBtn.addEventListener('click', () => {
    const allIds = (state.catalog.tracks || []).map((t) => t.id);
    openDeleteModal(allIds, true);
  });

  delCancelBtn.addEventListener('click', () => deleteModal.classList.add('hidden'));

  delConfirmBtn.addEventListener('click', async () => {
    delConfirmBtn.disabled = true;
    try {
      const res = await fetch('/api/tracks/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': SESSION_TOKEN,
        },
        body: JSON.stringify({
          ids: state.pendingDeleteIds,
          confirmAllText: state.pendingDeleteAll ? delConfirmInput.value : undefined,
        }),
      });
      const data = await res.json();
      deleteModal.classList.add('hidden');

      if (!res.ok) {
        showAlert(data.error || 'Xóa bài thất bại.', 'error');
        return;
      }

      let msg = `Đã xóa ${data.deletedIds.length} bài hát.`;
      if (data.missingAudioFiles?.length) {
        msg += ` (Lưu ý: tệp MP3 không có trên đĩa cục bộ trước đó: ${data.missingAudioFiles.join(', ')}; vẫn đã xóa khỏi danh mục & Git.)`;
      }
      if (data.leftoverAudioFiles?.length) {
        msg += ` Cảnh báo: còn sót tệp MP3 chưa xóa được: ${data.leftoverAudioFiles.map((x) => x.file).join(', ')}`;
        showAlert(msg, 'warn');
      } else {
        showAlert(msg, 'ok');
      }

      updateRemoteWarning(data.gitPreflight);
      updateMissingLocalWarning(data.missingLocalAudio);

      const summaryList = (data.deletedTitles || [])
        .slice(0, 3)
        .map((t) => `${t.artist} - ${t.title}`)
        .join(', ');
      const suffix = data.deletedTitles?.length > 3 ? ` (+${data.deletedTitles.length - 3})` : '';

      showGitPanel({
        addPaths: data.addPaths,
        removePaths: data.removePaths,
        affectedPaths: data.affectedPaths,
        git: data.git,
        defaultCommitMsg: `Remove track(s): ${summaryList}${suffix}`,
      });

      state.selectedIds.clear();
      await refreshCatalog(false);
    } catch (err) {
      deleteModal.classList.add('hidden');
      showAlert(`Lỗi khi xóa bài: ${err.message}`, 'error');
    } finally {
      delConfirmBtn.disabled = false;
    }
  });

  gitToggleBtn.addEventListener('click', () => {
    state.gitOpen = !state.gitOpen;
    gitBody.classList.toggle('hidden', !state.gitOpen);
    gitToggleBtn.textContent = state.gitOpen ? 'Thu gọn bảng Git' : 'Mở bảng Git';
  });

  gitCommitBtn.addEventListener('click', async () => {
    gitCommitBtn.disabled = true;
    gitOutput.classList.add('hidden');
    try {
      const res = await fetch('/api/git/commit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': SESSION_TOKEN,
        },
        body: JSON.stringify({
          addPaths: state.lastAddPaths,
          removePaths: state.lastRemovePaths,
          paths: state.lastAffectedPaths,
          message: gitCommitMsg.value.trim(),
        }),
      });
      const data = await res.json();
      gitOutput.classList.remove('hidden');
      gitOutput.textContent = data.rawOutput || data.output || data.error || '';
      if (res.ok) {
        gitPushBtn.disabled = false;
        showAlert('Đã commit thành công các tệp thay đổi.', 'ok');
      } else {
        showAlert(data.error || 'Git commit thất bại.', 'error');
      }
    } catch (err) {
      gitOutput.classList.remove('hidden');
      gitOutput.textContent = err.message;
      showAlert(`Lỗi git commit: ${err.message}`, 'error');
    } finally {
      gitCommitBtn.disabled = false;
    }
  });

  gitPushBtn.addEventListener('click', () => pushModal.classList.remove('hidden'));
  pushCancelBtn.addEventListener('click', () => pushModal.classList.add('hidden'));
  pushConfirmBtn.addEventListener('click', async () => {
    pushConfirmBtn.disabled = true;
    try {
      const res = await fetch('/api/git/push', {
        method: 'POST',
        headers: { 'X-Session-Token': SESSION_TOKEN },
      });
      const data = await res.json();
      pushModal.classList.add('hidden');
      gitOutput.classList.remove('hidden');
      gitOutput.textContent = data.rawOutput || data.output || data.error || '';
      if (res.ok) {
        showAlert('Đã push lên remote thành công.', 'ok');
      } else {
        showAlert(data.error || 'Git push thất bại.', 'error');
      }
    } catch (err) {
      pushModal.classList.add('hidden');
      showAlert(`Lỗi git push: ${err.message}`, 'error');
    } finally {
      pushConfirmBtn.disabled = false;
    }
  });

  gitReapplyBtn.addEventListener('click', async () => {
    gitReapplyBtn.disabled = true;
    try {
      const res = await fetch('/api/git/reapply', {
        method: 'POST',
        headers: { 'X-Session-Token': SESSION_TOKEN },
      });
      const data = await res.json();
      gitOutput.classList.remove('hidden');
      gitOutput.textContent = data.rawOutput || data.output || data.error || '';
      if (res.ok) {
        showAlert('Đã chạy git sparse-checkout reapply thành công.', 'ok');
        await refreshCatalog(false);
      } else {
        showAlert(data.error || 'Reapply sparse-checkout thất bại.', 'error');
      }
    } catch (err) {
      gitOutput.classList.remove('hidden');
      gitOutput.textContent = err.message;
      showAlert(`Lỗi reapply sparse-checkout: ${err.message}`, 'error');
    } finally {
      gitReapplyBtn.disabled = false;
    }
  });

  refreshCatalog(true).catch((err) => {
    showAlert(`Không tải được danh mục: ${err.message}`, 'error');
  });
})();
