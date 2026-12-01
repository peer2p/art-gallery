import { renderIcon, type AmbientAudioTrack, type Translator } from '@art-gallery/shared';
import { stripFileExtension } from './filenameUtils.js';

const SUPPORTED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'application/ogg',
  'audio/vorbis',
  'audio/opus',
]);

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isSupportedAudioFile(file: Pick<File, 'name' | 'type'>): boolean {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.mp3') || lowerName.endsWith('.ogg')) return true;
  const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  return SUPPORTED_AUDIO_MIMES.has(normalizedMime);
}

export function clampAudioVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.35;
  return Math.max(0, Math.min(1, value));
}

function renderAudioTrackRow(track: AmbientAudioTrack, index: number, total: number, t: Translator): string {
  const assetUrl = `/api/assets/${encodeURIComponent(track.assetId)}/file`;
  return `
    <div class="bo-audio-row" data-audio-track-row>
      <span class="bo-audio-index" data-audio-track-index>${index + 1}.</span>
      <input type="hidden" name="ambientAudioAssetId" value="${escapeHtml(track.assetId)}" />
      <input
        type="text"
        name="ambientAudioTitle"
        class="bo-audio-title-input"
        value="${escapeHtml(track.title)}"
        placeholder="${escapeHtml(t('backoffice.exhibitions.backgroundMusicTrackTitle'))}"
        aria-label="${escapeHtml(t('backoffice.exhibitions.backgroundMusicTrackTitle'))}"
        required
      />
      <audio class="bo-audio-preview" controls preload="none" src="${escapeHtml(assetUrl)}"></audio>
      <div class="bo-audio-row-actions">
        <button
          type="button"
          class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
          data-audio-move-up
          aria-label="${escapeHtml(t('backoffice.exhibitions.backgroundMusicMoveUp'))}"
          title="${escapeHtml(t('backoffice.exhibitions.backgroundMusicMoveUp'))}"
          ${index === 0 ? 'disabled' : ''}
        >${renderIcon('arrow-up', { size: 14 })}</button>
        <button
          type="button"
          class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
          data-audio-move-down
          aria-label="${escapeHtml(t('backoffice.exhibitions.backgroundMusicMoveDown'))}"
          title="${escapeHtml(t('backoffice.exhibitions.backgroundMusicMoveDown'))}"
          ${index === total - 1 ? 'disabled' : ''}
        >${renderIcon('arrow-down', { size: 14 })}</button>
        <button
          type="button"
          class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon"
          data-audio-remove
          aria-label="${escapeHtml(t('backoffice.exhibitions.backgroundMusicRemove'))}"
          title="${escapeHtml(t('backoffice.exhibitions.backgroundMusicRemove'))}"
        >${renderIcon('trash', { size: 14 })}</button>
      </div>
    </div>
  `;
}

export function renderAudioPlaylistFieldset(
  tracks: AmbientAudioTrack[],
  volume: number,
  t: Translator,
): string {
  const volumePercent = Math.round(clampAudioVolume(volume) * 100);
  const rowsHtml = tracks.map((track, idx) => renderAudioTrackRow(track, idx, tracks.length, t)).join('');

  return `
    <fieldset class="bo-fieldset bo-audio-fieldset" data-audio-playlist-section>
      <legend class="bo-legend-icon">${renderIcon('music', { size: 15 })} ${escapeHtml(t('backoffice.exhibitions.backgroundMusic'))}</legend>
      <div class="bo-audio-controls-row">
        <div class="bo-field bo-audio-volume-field">
          <label for="bo-audio-volume-slider">${escapeHtml(t('backoffice.exhibitions.backgroundMusicVolume'))}</label>
          <div class="bo-audio-volume-wrap">
            <input
              id="bo-audio-volume-slider"
              name="ambientAudioVolumePercent"
              type="range"
              min="0"
              max="100"
              step="1"
              value="${volumePercent}"
              data-audio-volume-slider
            />
            <span class="bo-audio-volume-value" data-audio-volume-value>${volumePercent}%</span>
          </div>
        </div>
        <div class="bo-field bo-audio-upload-field">
          <label>${escapeHtml(t('backoffice.exhibitions.backgroundMusicUpload'))}</label>
          <div class="bo-audio-upload-zone" data-audio-upload-zone tabindex="0" role="button">
            <input
              type="file"
              class="bo-dropzone-input"
              accept=".mp3,.ogg,audio/mpeg,audio/ogg"
              multiple
              tabindex="-1"
              data-audio-upload-input
            />
            <span class="bo-dropzone-icon" aria-hidden="true">${renderIcon('music', { size: 20 })}</span>
            <span class="bo-dropzone-cta">${escapeHtml(t('backoffice.dropzone.cta'))}</span>
            <span class="bo-dropzone-hint">${escapeHtml(t('backoffice.dropzone.accepted', { formats: '.mp3, .ogg' }))}</span>
          </div>
          <p class="bo-audio-error" data-audio-upload-error hidden></p>
        </div>
      </div>
      <div class="bo-audio-list" data-audio-playlist-list>
        ${rowsHtml}
      </div>
      <p class="bo-audio-empty" data-audio-playlist-empty${tracks.length > 0 ? ' hidden' : ''}>
        ${escapeHtml(t('backoffice.exhibitions.backgroundMusicEmpty'))}
      </p>
    </fieldset>
  `;
}

export interface BindAudioPlaylistOptions {
  t: Translator;
  uploadAudio: (file: File, title: string) => Promise<{ id: string; url: string }>;
}

export function bindAudioPlaylistFieldset(form: HTMLFormElement, options: BindAudioPlaylistOptions): void {
  const { t, uploadAudio } = options;
  const section = form.querySelector<HTMLElement>('[data-audio-playlist-section]');
  if (!section) return;

  const volumeSlider = section.querySelector<HTMLInputElement>('[data-audio-volume-slider]');
  const volumeValue = section.querySelector<HTMLElement>('[data-audio-volume-value]');
  const uploadZone = section.querySelector<HTMLElement>('[data-audio-upload-zone]');
  const uploadInput = section.querySelector<HTMLInputElement>('[data-audio-upload-input]');
  const errorEl = section.querySelector<HTMLElement>('[data-audio-upload-error]');
  const listEl = section.querySelector<HTMLElement>('[data-audio-playlist-list]');
  const emptyEl = section.querySelector<HTMLElement>('[data-audio-playlist-empty]');

  volumeSlider?.addEventListener('input', () => {
    if (volumeValue) {
      volumeValue.textContent = `${volumeSlider.value}%`;
    }
  });

  const syncRowControls = () => {
    if (!listEl) return;
    const rows = Array.from(listEl.querySelectorAll<HTMLElement>('[data-audio-track-row]'));
    rows.forEach((row, index) => {
      const idxEl = row.querySelector<HTMLElement>('[data-audio-track-index]');
      if (idxEl) idxEl.textContent = `${index + 1}.`;
      const upBtn = row.querySelector<HTMLButtonElement>('[data-audio-move-up]');
      const downBtn = row.querySelector<HTMLButtonElement>('[data-audio-move-down]');
      if (upBtn) upBtn.disabled = index === 0;
      if (downBtn) downBtn.disabled = index === rows.length - 1;
    });
    if (emptyEl) {
      emptyEl.hidden = rows.length > 0;
    }
  };

  listEl?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const row = target?.closest<HTMLElement>('[data-audio-track-row]');
    if (!row || !listEl) return;

    if (target?.closest('[data-audio-remove]')) {
      row.remove();
      syncRowControls();
      return;
    }

    if (target?.closest('[data-audio-move-up]')) {
      const prev = row.previousElementSibling;
      if (prev) {
        listEl.insertBefore(row, prev);
        syncRowControls();
      }
      return;
    }

    if (target?.closest('[data-audio-move-down]')) {
      const next = row.nextElementSibling;
      if (next) {
        listEl.insertBefore(next, row);
        syncRowControls();
      }
    }
  });

  const showError = (message: string | null) => {
    if (!errorEl) return;
    if (message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
  };

  const handleFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (!fileArray.length || !listEl) return;

    const validFiles = fileArray.filter((f) => isSupportedAudioFile(f));
    const hasInvalid = validFiles.length < fileArray.length;
    showError(hasInvalid ? t('backoffice.exhibitions.backgroundMusicInvalidFormat') : null);
    if (!validFiles.length) return;

    for (const file of validFiles) {
      const title = stripFileExtension(file.name) || file.name;
      const uploaded = await uploadAudio(file, title);
      const temp = document.createElement('div');
      const currentCount = listEl.querySelectorAll('[data-audio-track-row]').length;
      temp.innerHTML = renderAudioTrackRow(
        { assetId: uploaded.id, title },
        currentCount,
        currentCount + 1,
        t,
      );
      const newRow = temp.firstElementChild;
      if (newRow) {
        listEl.appendChild(newRow);
        syncRowControls();
      }
    }
  };

  uploadInput?.addEventListener('change', () => {
    const files = uploadInput.files;
    if (files && files.length > 0) {
      void handleFiles(files).finally(() => {
        uploadInput.value = '';
      });
    }
  });

  if (uploadZone && uploadInput) {
    uploadZone.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.bo-dropzone-input')) return;
      uploadInput.click();
    });

    uploadZone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        uploadInput.click();
      }
    });

    const setDragging = (dragging: boolean) => {
      uploadZone.dataset.dragging = String(dragging);
    };

    uploadZone.addEventListener('dragenter', (event) => {
      event.preventDefault();
      setDragging(true);
    });
    uploadZone.addEventListener('dragover', (event) => {
      event.preventDefault();
      setDragging(true);
    });
    uploadZone.addEventListener('dragleave', (event) => {
      if (!uploadZone.contains(event.relatedTarget as Node | null)) {
        setDragging(false);
      }
    });
    uploadZone.addEventListener('drop', (event) => {
      event.preventDefault();
      setDragging(false);
      if (event.dataTransfer?.files?.length) {
        void handleFiles(event.dataTransfer.files);
      }
    });
  }

  syncRowControls();
}

export function extractAudioPlaylistFromFormData(fd: FormData): {
  ambientAudioPlaylist: AmbientAudioTrack[];
  ambientAudioVolume: number;
} {
  const assetIds = fd.getAll('ambientAudioAssetId').map((v) => String(v).trim());
  const titles = fd.getAll('ambientAudioTitle').map((v) => String(v).trim());
  const ambientAudioPlaylist: AmbientAudioTrack[] = [];

  for (let i = 0; i < assetIds.length; i++) {
    const assetId = assetIds[i];
    if (!assetId) continue;
    const title = titles[i] || `Track ${ambientAudioPlaylist.length + 1}`;
    ambientAudioPlaylist.push({ assetId, title });
  }

  const rawPercent = Number(fd.get('ambientAudioVolumePercent'));
  const ambientAudioVolume = Number.isFinite(rawPercent)
    ? clampAudioVolume(rawPercent / 100)
    : 0.35;

  return {
    ambientAudioPlaylist,
    ambientAudioVolume,
  };
}
