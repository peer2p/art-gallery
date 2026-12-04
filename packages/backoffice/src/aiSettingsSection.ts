import {
  AI_ENDPOINT_PRESETS,
  AI_PROTOCOL_INFO,
  AI_PROVIDER_PROTOCOLS,
  AI_VISION_MAX_DIM_OPTIONS,
  DEFAULT_AI_VISION_MAX_DIM,
  DEFAULT_AZURE_API_VERSION,
  DEFAULT_OLLAMA_NUM_CTX,
  findMatchingPreset,
  renderAlert,
  renderIcon,
  resolveProtocol,
  type AIEndpointPreset,
  type AIProviderProtocol,
  type AISettingsPublicResponse,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import { api } from './api.js';
import { renderHelpButton } from './helpDialog.js';
import { showToast } from './toast.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface AISettingsSectionDeps {
  saveAISettings: typeof api.saveAISettings;
  testAIConnection: typeof api.testAIConnection;
  discoverAIModels: typeof api.discoverAIModels;
}

export function renderAISettingsCard(
  ai: AISettingsPublicResponse,
  t: Translator,
  discoveredModels: string[] = [],
): string {
  const protocol = resolveProtocol(ai);
  const protoInfo = AI_PROTOCOL_INFO[protocol];
  const matchedPreset = findMatchingPreset(ai);
  const featuredPresets = AI_ENDPOINT_PRESETS.filter((p) => p.featured);
  const nativePresets = AI_ENDPOINT_PRESETS.filter((p) => p.category === 'native');
  const cloudPresets = AI_ENDPOINT_PRESETS.filter((p) => p.category === 'cloud');
  const localPresets = AI_ENDPOINT_PRESETS.filter((p) => p.category === 'local');

  const modelCandidates = buildModelCandidates(matchedPreset, discoveredModels, ai.model);
  const useCustomModel = Boolean(ai.model && !modelCandidates.includes(ai.model));
  const requiresKey = matchedPreset ? matchedPreset.requiresKey : protocol !== 'ollama_native';

  const keyPlaceholder = ai.hasApiKey
    ? t('backoffice.settings.aiApiKeySavedPlaceholder')
    : protoInfo.keyPlaceholder;

  return `
    <form class="bo-card bo-ai-card" data-ai-settings-form>
      <div class="bo-form-header">
        <h2 class="bo-heading-icon">
          ${renderIcon('cpu', { size: 18 })}
          <span>${escapeHtml(t('backoffice.settings.aiHeading'))}</span>
        </h2>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-ai-test-btn>
            ${renderIcon('sparkles', { size: 14 })}
            <span data-ai-test-btn-label>${escapeHtml(t('backoffice.settings.aiTestConnection'))}</span>
          </button>
          ${renderHelpButton('ai', t)}
        </div>
      </div>

      <div class="bo-checkbox-row" style="margin-bottom:14px;">
        <label>
          <input name="aiEnabled" type="checkbox" ${ai.enabled ? 'checked' : ''} />
          ${escapeHtml(t('backoffice.settings.aiEnabled'))}
        </label>
      </div>

      <div class="bo-ai-presets-section">
        <div class="bo-ai-presets-header">
          <span class="bo-ai-label">${escapeHtml(t('backoffice.settings.aiQuickPresets'))}</span>
          <span class="bo-ai-hint">${escapeHtml(t('backoffice.settings.aiQuickPresetsHint'))}</span>
        </div>
        <div class="bo-ai-quick-presets" role="group" aria-label="${escapeHtml(t('backoffice.settings.aiQuickPresets'))}">
          ${featuredPresets
            .map(
              (preset) => `
            <button
              type="button"
              class="bo-ai-preset-pill"
              data-ai-quick-preset="${escapeHtml(preset.id)}"
              data-active="${matchedPreset?.id === preset.id ? 'true' : 'false'}"
            >${escapeHtml(preset.shortLabel || preset.label)}</button>
          `,
            )
            .join('')}
        </div>
      </div>

      <div class="bo-row bo-row--2" style="margin-top:12px;">
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiAllPresets'))}</label>
          <select name="aiPreset" data-ai-preset-select>
            <option value="" ${!matchedPreset ? 'selected' : ''}>${escapeHtml(t('backoffice.settings.aiPresetCustom'))}</option>
            <optgroup label="${escapeHtml(t('backoffice.settings.aiPresetGroupNative'))}">
              ${nativePresets
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${matchedPreset?.id === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`,
                )
                .join('')}
            </optgroup>
            <optgroup label="${escapeHtml(t('backoffice.settings.aiPresetGroupCloud'))}">
              ${cloudPresets
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${matchedPreset?.id === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`,
                )
                .join('')}
            </optgroup>
            <optgroup label="${escapeHtml(t('backoffice.settings.aiPresetGroupLocal'))}">
              ${localPresets
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${matchedPreset?.id === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`,
                )
                .join('')}
            </optgroup>
          </select>
        </div>

        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiProtocol'))}</label>
          <select name="aiProtocol" data-ai-protocol-select>
            ${AI_PROVIDER_PROTOCOLS.map((protoId) => {
              const info = AI_PROTOCOL_INFO[protoId];
              return `<option value="${protoId}" ${protocol === protoId ? 'selected' : ''}>${escapeHtml(info.label)}</option>`;
            }).join('')}
          </select>
        </div>
      </div>

      <div class="bo-ai-info-banner" data-ai-info-banner>
        <code class="bo-ai-auth-badge" data-ai-auth-badge>${escapeHtml(protoInfo.authSummary)}</code>
        <p class="bo-ai-info-desc" data-ai-info-desc>${escapeHtml(matchedPreset ? matchedPreset.description : protoInfo.description)}</p>
      </div>

      <div class="bo-row bo-row--2" style="margin-top:12px;">
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiBaseUrl'))}</label>
          <input
            name="aiBaseUrl"
            type="text"
            value="${escapeHtml(ai.baseUrl)}"
            placeholder="${escapeHtml(protoInfo.urlPlaceholder)}"
            data-ai-base-url
          />
        </div>

        <div class="bo-field">
          <div class="bo-ai-label-row">
            <label>${escapeHtml(t('backoffice.settings.aiApiKey'))}</label>
            <span class="bo-ai-hint" data-ai-key-hint>${escapeHtml(
              requiresKey ? t('backoffice.settings.aiApiKeyRequiredHint') : t('backoffice.settings.aiApiKeyOptionalHint'),
            )}</span>
          </div>
          <div class="bo-ai-input-group">
            <input
              name="aiApiKey"
              type="password"
              value=""
              placeholder="${escapeHtml(keyPlaceholder)}"
              autocomplete="new-password"
              data-ai-api-key
            />
            <button
              type="button"
              class="bo-btn bo-btn--secondary bo-ai-icon-btn"
              data-ai-toggle-key
              aria-label="${escapeHtml(t('backoffice.settings.aiToggleKeyVisibility'))}"
              title="${escapeHtml(t('backoffice.settings.aiToggleKeyVisibility'))}"
            >${renderIcon('eye', { size: 15 })}</button>
          </div>
          ${
            ai.hasApiKey
              ? `<label class="bo-ai-clear-key"><input name="aiClearApiKey" type="checkbox" /> ${escapeHtml(t('backoffice.settings.aiApiKeyClear'))}</label>`
              : ''
          }
        </div>
      </div>

      <div class="bo-field" style="margin-top:8px;">
        <div class="bo-ai-label-row">
          <label>${escapeHtml(t('backoffice.settings.aiModel'))}</label>
          <button type="button" class="bo-ai-link-btn" data-ai-toggle-custom-model>
            ${escapeHtml(useCustomModel ? t('backoffice.settings.aiUsePresetList') : t('backoffice.settings.aiCustomModelId'))}
          </button>
        </div>
        <div class="bo-ai-input-group">
          <select name="aiModelSelect" data-ai-model-select ${useCustomModel ? 'hidden' : ''}>
            ${modelCandidates
              .map(
                (m) => `<option value="${escapeHtml(m)}" ${m === ai.model ? 'selected' : ''}>${escapeHtml(m)}</option>`,
              )
              .join('')}
          </select>
          <input
            name="aiModelCustom"
            type="text"
            value="${escapeHtml(ai.model)}"
            placeholder="${escapeHtml(protoInfo.modelPlaceholder)}"
            data-ai-model-custom
            ${useCustomModel ? '' : 'hidden'}
          />
          <button
            type="button"
            class="bo-btn bo-btn--secondary bo-ai-icon-btn"
            data-ai-refresh-models
            aria-label="${escapeHtml(t('backoffice.settings.aiRefreshModels'))}"
            title="${escapeHtml(t('backoffice.settings.aiRefreshModels'))}"
          >${renderIcon('refresh-cw', { size: 15 })}</button>
        </div>
      </div>

      <div class="bo-row bo-row--2" data-ai-proto-extra="azure_openai" ${protocol === 'azure_openai' ? '' : 'hidden'}>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiAzureApiVersion'))}</label>
          <input name="aiAzureApiVersion" type="text" value="${escapeHtml(ai.azureApiVersion || DEFAULT_AZURE_API_VERSION)}" placeholder="${DEFAULT_AZURE_API_VERSION}" />
        </div>
      </div>

      <div class="bo-row bo-row--2" data-ai-proto-extra="ollama_native" ${protocol === 'ollama_native' ? '' : 'hidden'}>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiOllamaNumCtx'))}</label>
          <input name="aiOllamaNumCtx" type="number" min="2048" max="262144" step="1024" value="${escapeHtml(String(ai.ollamaNumCtx || DEFAULT_OLLAMA_NUM_CTX))}" />
        </div>
      </div>

      <div class="bo-row bo-row--2" data-ai-proto-extra="openai_responses" ${protocol === 'openai_responses' ? '' : 'hidden'}>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.settings.aiReasoningEffort'))}</label>
          <select name="aiReasoningEffort">
            <option value="" ${!ai.reasoningEffort ? 'selected' : ''}>${escapeHtml(t('backoffice.settings.aiReasoningEffortDefault'))}</option>
            <option value="low" ${ai.reasoningEffort === 'low' ? 'selected' : ''}>low</option>
            <option value="medium" ${ai.reasoningEffort === 'medium' ? 'selected' : ''}>medium</option>
            <option value="high" ${ai.reasoningEffort === 'high' ? 'selected' : ''}>high</option>
          </select>
        </div>
      </div>

      <fieldset class="bo-fieldset" style="margin-top:16px;">
        <legend>${escapeHtml(t('backoffice.settings.aiPromptsSection'))}</legend>
        <div class="bo-field">
          <label>${renderIcon('image', { size: 14 })} ${escapeHtml(t('backoffice.settings.aiVisionMaxDim'))}</label>
          <p class="bo-ai-hint" style="margin:0 0 6px;">${escapeHtml(t('backoffice.settings.aiVisionMaxDimHint'))}</p>
          <select name="aiVisionMaxDim">
            ${AI_VISION_MAX_DIM_OPTIONS.map((dim) => {
              const currentDim = ai.visionMaxDim ?? DEFAULT_AI_VISION_MAX_DIM;
              const key = `backoffice.settings.aiVisionMaxDim${dim}` as TranslationKey;
              return `<option value="${dim}" ${currentDim === dim ? 'selected' : ''}>${escapeHtml(t(key))}</option>`;
            }).join('')}
          </select>
        </div>
        <div class="bo-field" style="margin-top:12px;">
          <label>${renderIcon('sparkles', { size: 14 })} ${escapeHtml(t('backoffice.settings.aiDescriptionPromptSuffix'))}</label>
          <p class="bo-ai-hint" style="margin:0 0 6px;">${escapeHtml(t('backoffice.settings.aiDescriptionPromptSuffixHint'))}</p>
          <textarea
            name="aiDescriptionPromptSuffix"
            rows="3"
            placeholder="${escapeHtml(t('backoffice.settings.aiDescriptionPromptSuffixPlaceholder'))}"
          >${escapeHtml(ai.descriptionPromptSuffix ?? '')}</textarea>
        </div>
      </fieldset>

      <div data-ai-test-status style="margin-top:10px;"></div>

      <div class="bo-form-actions">
        <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
      </div>
    </form>
  `;
}

function buildModelCandidates(
  preset: AIEndpointPreset | undefined,
  discoveredModels: string[],
  currentModel: string,
): string[] {
  const list: string[] = [];
  const add = (m?: string) => {
    const trimmed = (m || '').trim();
    if (trimmed && !list.includes(trimmed)) list.push(trimmed);
  };
  for (const m of discoveredModels) add(m);
  if (preset?.defaultModel) add(preset.defaultModel);
  for (const m of preset?.suggestedModels ?? []) add(m);
  if (currentModel) add(currentModel);
  if (list.length === 0) add('gpt-4o');
  return list;
}

export function bindAISettingsCard(
  container: HTMLElement,
  initialAI: AISettingsPublicResponse,
  t: Translator,
  onSaved: () => Promise<void>,
  deps: AISettingsSectionDeps = api,
): void {
  const form = container.querySelector<HTMLFormElement>('[data-ai-settings-form]');
  if (!form) return;

  const presetSelect = form.querySelector<HTMLSelectElement>('[data-ai-preset-select]')!;
  const protocolSelect = form.querySelector<HTMLSelectElement>('[data-ai-protocol-select]')!;
  const baseUrlInput = form.querySelector<HTMLInputElement>('[data-ai-base-url]')!;
  const apiKeyInput = form.querySelector<HTMLInputElement>('[data-ai-api-key]')!;
  const keyHintEl = form.querySelector<HTMLElement>('[data-ai-key-hint]')!;
  const toggleKeyBtn = form.querySelector<HTMLButtonElement>('[data-ai-toggle-key]')!;
  const modelSelect = form.querySelector<HTMLSelectElement>('[data-ai-model-select]')!;
  const modelCustomInput = form.querySelector<HTMLInputElement>('[data-ai-model-custom]')!;
  const toggleCustomModelBtn = form.querySelector<HTMLButtonElement>('[data-ai-toggle-custom-model]')!;
  const refreshModelsBtn = form.querySelector<HTMLButtonElement>('[data-ai-refresh-models]')!;
  const testBtn = form.querySelector<HTMLButtonElement>('[data-ai-test-btn]')!;
  const testBtnLabel = form.querySelector<HTMLElement>('[data-ai-test-btn-label]')!;
  const testStatusHost = form.querySelector<HTMLElement>('[data-ai-test-status]')!;
  const authBadgeEl = form.querySelector<HTMLElement>('[data-ai-auth-badge]')!;
  const infoDescEl = form.querySelector<HTMLElement>('[data-ai-info-desc]')!;

  let customModelMode = !modelCustomInput.hidden;
  let discoveredModels: string[] = [];

  const getActiveModel = (): string =>
    (customModelMode ? modelCustomInput.value : modelSelect.value).trim();

  const populateModelSelect = (preset: AIEndpointPreset | undefined, selectedModel: string) => {
    const candidates = buildModelCandidates(preset, discoveredModels, selectedModel);
    modelSelect.innerHTML = candidates
      .map(
        (m) => `<option value="${escapeHtml(m)}" ${m === selectedModel ? 'selected' : ''}>${escapeHtml(m)}</option>`,
      )
      .join('');
    if (selectedModel && candidates.includes(selectedModel)) {
      modelSelect.value = selectedModel;
    }
    modelCustomInput.value = selectedModel || modelSelect.value;
  };

  const syncProtocolAndPresetUI = () => {
    const protocol = resolveProtocol({ protocol: protocolSelect.value as AIProviderProtocol });
    const protoInfo = AI_PROTOCOL_INFO[protocol];
    const matched = findMatchingPreset({
      protocol,
      baseUrl: baseUrlInput.value,
      model: getActiveModel(),
    });

    presetSelect.value = matched?.id ?? '';
    form.querySelectorAll<HTMLButtonElement>('[data-ai-quick-preset]').forEach((btn) => {
      btn.dataset.active = matched?.id === btn.dataset.aiQuickPreset ? 'true' : 'false';
    });

    authBadgeEl.textContent = protoInfo.authSummary;
    infoDescEl.textContent = matched ? matched.description : protoInfo.description;
    baseUrlInput.placeholder = protoInfo.urlPlaceholder;
    if (!initialAI.hasApiKey) {
      apiKeyInput.placeholder = protoInfo.keyPlaceholder;
    }
    const requiresKey = matched ? matched.requiresKey : protocol !== 'ollama_native';
    keyHintEl.textContent = requiresKey
      ? t('backoffice.settings.aiApiKeyRequiredHint')
      : t('backoffice.settings.aiApiKeyOptionalHint');
    modelCustomInput.placeholder = protoInfo.modelPlaceholder;

    form.querySelectorAll<HTMLElement>('[data-ai-proto-extra]').forEach((el) => {
      el.hidden = el.dataset.aiProtoExtra !== protocol;
    });
  };

  const applyPreset = (presetId: string) => {
    const preset = AI_ENDPOINT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    discoveredModels = [];
    protocolSelect.value = preset.protocol;
    baseUrlInput.value = preset.baseUrl;
    customModelMode = false;
    modelSelect.hidden = false;
    modelCustomInput.hidden = true;
    toggleCustomModelBtn.textContent = t('backoffice.settings.aiCustomModelId');
    populateModelSelect(preset, preset.defaultModel);

    if (preset.azureApiVersion) {
      const azureInput = form.querySelector<HTMLInputElement>('input[name="aiAzureApiVersion"]');
      if (azureInput) azureInput.value = preset.azureApiVersion;
    }
    if (preset.ollamaNumCtx) {
      const ctxInput = form.querySelector<HTMLInputElement>('input[name="aiOllamaNumCtx"]');
      if (ctxInput) ctxInput.value = String(preset.ollamaNumCtx);
    }
    syncProtocolAndPresetUI();
  };

  form.querySelectorAll<HTMLButtonElement>('[data-ai-quick-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const presetId = btn.dataset.aiQuickPreset;
      if (presetId) applyPreset(presetId);
    });
  });

  presetSelect.addEventListener('change', () => {
    if (presetSelect.value) {
      applyPreset(presetSelect.value);
    } else {
      syncProtocolAndPresetUI();
    }
  });

  protocolSelect.addEventListener('change', () => {
    syncProtocolAndPresetUI();
  });

  baseUrlInput.addEventListener('input', () => {
    syncProtocolAndPresetUI();
  });

  modelSelect.addEventListener('change', () => {
    modelCustomInput.value = modelSelect.value;
    syncProtocolAndPresetUI();
  });

  toggleKeyBtn.addEventListener('click', () => {
    const isPassword = apiKeyInput.type === 'password';
    apiKeyInput.type = isPassword ? 'text' : 'password';
    toggleKeyBtn.innerHTML = renderIcon(isPassword ? 'eye-off' : 'eye', { size: 15 });
  });

  toggleCustomModelBtn.addEventListener('click', () => {
    customModelMode = !customModelMode;
    if (customModelMode) {
      modelCustomInput.value = modelSelect.value || modelCustomInput.value;
      modelSelect.hidden = true;
      modelCustomInput.hidden = false;
      toggleCustomModelBtn.textContent = t('backoffice.settings.aiUsePresetList');
      modelCustomInput.focus();
    } else {
      const matched = findMatchingPreset({
        protocol: protocolSelect.value as AIProviderProtocol,
        baseUrl: baseUrlInput.value,
        model: modelCustomInput.value,
      });
      populateModelSelect(matched, modelCustomInput.value);
      modelSelect.hidden = false;
      modelCustomInput.hidden = true;
      toggleCustomModelBtn.textContent = t('backoffice.settings.aiCustomModelId');
    }
  });

  const buildProbePayload = () => {
    const fd = new FormData(form);
    const protocol = resolveProtocol({ protocol: String(fd.get('aiProtocol') ?? 'openai') as AIProviderProtocol });
    return {
      protocol,
      baseUrl: String(fd.get('aiBaseUrl') ?? '').trim(),
      apiKey: String(fd.get('aiApiKey') ?? '').trim(),
      model: getActiveModel(),
      azureApiVersion: String(fd.get('aiAzureApiVersion') ?? '').trim() || undefined,
      ollamaNumCtx: Number(fd.get('aiOllamaNumCtx') || 0) || undefined,
      reasoningEffort: (String(fd.get('aiReasoningEffort') ?? '') as '' | 'low' | 'medium' | 'high') || undefined,
    };
  };

  refreshModelsBtn.addEventListener('click', async () => {
    refreshModelsBtn.disabled = true;
    try {
      const probe = buildProbePayload();
      const res = await deps.discoverAIModels(probe);
      discoveredModels = res.models;
      const matched = findMatchingPreset(probe);
      const current = getActiveModel();
      populateModelSelect(matched, current || res.models[0] || '');
      if (customModelMode && res.models.length > 0) {
        customModelMode = false;
        modelSelect.hidden = false;
        modelCustomInput.hidden = true;
        toggleCustomModelBtn.textContent = t('backoffice.settings.aiCustomModelId');
      }
      showToast({
        variant: 'success',
        message: t('backoffice.settings.aiModelsLoaded', { count: res.models.length }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast({
        variant: 'error',
        message: t('backoffice.settings.aiModelsFailed', { error: msg }),
      });
    } finally {
      refreshModelsBtn.disabled = false;
    }
  });

  testBtn.addEventListener('click', async () => {
    testBtn.disabled = true;
    testBtnLabel.textContent = t('backoffice.settings.aiTesting');
    testStatusHost.innerHTML = '';
    try {
      const probe = buildProbePayload();
      const result = await deps.testAIConnection(probe);
      if (result.ok) {
        const msg = t('backoffice.settings.aiTestSuccess', {
          model: result.model || probe.model,
          ms: result.latencyMs,
        });
        testStatusHost.innerHTML = renderAlert({ variant: 'success', compact: true, message: msg });
        showToast({ variant: 'success', message: msg });
      } else {
        const msg = t('backoffice.settings.aiTestFailed', { error: result.error || 'Unknown error' });
        testStatusHost.innerHTML = renderAlert({ variant: 'danger', compact: true, message: msg });
        showToast({ variant: 'error', message: msg });
      }
    } catch (err) {
      const msg = t('backoffice.settings.aiTestFailed', {
        error: err instanceof Error ? err.message : String(err),
      });
      testStatusHost.innerHTML = renderAlert({ variant: 'danger', compact: true, message: msg });
      showToast({ variant: 'error', message: msg });
    } finally {
      testBtn.disabled = false;
      testBtnLabel.textContent = t('backoffice.settings.aiTestConnection');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const protocol = resolveProtocol({ protocol: String(fd.get('aiProtocol') ?? 'openai') as AIProviderProtocol });
    try {
      await deps.saveAISettings({
        enabled: fd.get('aiEnabled') === 'on',
        protocol,
        baseUrl: String(fd.get('aiBaseUrl') ?? '').trim(),
        apiKey: String(fd.get('aiApiKey') ?? '').trim(),
        clearApiKey: fd.get('aiClearApiKey') === 'on',
        model: getActiveModel(),
        azureApiVersion: String(fd.get('aiAzureApiVersion') ?? '').trim() || undefined,
        ollamaNumCtx: Number(fd.get('aiOllamaNumCtx') || 0) || undefined,
        reasoningEffort: (String(fd.get('aiReasoningEffort') ?? '') as '' | 'low' | 'medium' | 'high') || undefined,
        visionMaxDim: Number(fd.get('aiVisionMaxDim') || DEFAULT_AI_VISION_MAX_DIM),
        descriptionPromptSuffix: String(fd.get('aiDescriptionPromptSuffix') ?? ''),
      });
      showToast({ variant: 'success', message: t('backoffice.settings.aiSaved') });
      await onSaved();
    } catch (err) {
      showToast({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Save failed',
      });
    }
  });
}
