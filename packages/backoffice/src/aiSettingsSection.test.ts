// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator, DEFAULT_AI_SETTINGS, type AISettingsPublicResponse } from '@art-gallery/shared';
import { bindAISettingsCard, renderAISettingsCard } from './aiSettingsSection.js';
import {
  bindGenerateArtworkDescriptionButton,
  renderGenerateDescriptionButton,
} from './aiArtworkDescription.js';

describe('@art-gallery/backoffice AI settings & artwork description UI', () => {
  const t = createTranslator('en');

  const initialAI: AISettingsPublicResponse = {
    ...DEFAULT_AI_SETTINGS,
    apiKey: '',
    hasApiKey: false,
  };

  it('switches quick presets, toggles custom model ID, tests connection, and saves prompt suffix', async () => {
    const container = document.createElement('div');
    container.innerHTML = renderAISettingsCard(initialAI, t);

    const saveAISettings = vi.fn().mockResolvedValue({ ...initialAI, enabled: true, hasApiKey: false });
    const testAIConnection = vi.fn().mockResolvedValue({
      ok: true,
      latencyMs: 120,
      model: 'claude-sonnet-4-5',
      reply: 'OK',
    });
    const discoverAIModels = vi.fn().mockResolvedValue({ models: ['claude-sonnet-4-5', 'claude-opus-4-1'] });
    const onSaved = vi.fn().mockResolvedValue(undefined);

    bindAISettingsCard(container, initialAI, t, onSaved, {
      saveAISettings,
      testAIConnection,
      discoverAIModels,
    });

    // Click Claude quick preset pill
    const claudePill = container.querySelector<HTMLButtonElement>('[data-ai-quick-preset="anthropic"]')!;
    claudePill.click();

    const protocolSelect = container.querySelector<HTMLSelectElement>('[data-ai-protocol-select]')!;
    const baseUrlInput = container.querySelector<HTMLInputElement>('[data-ai-base-url]')!;
    expect(protocolSelect.value).toBe('anthropic');
    expect(baseUrlInput.value).toBe('https://api.anthropic.com/v1');

    // Toggle custom model ID
    const toggleCustomBtn = container.querySelector<HTMLButtonElement>('[data-ai-toggle-custom-model]')!;
    toggleCustomBtn.click();
    const customInput = container.querySelector<HTMLInputElement>('[data-ai-model-custom]')!;
    expect(customInput.hidden).toBe(false);
    customInput.value = 'claude-custom-vision';

    // Fill vision resolution, prompt suffix & enable
    const enabledBox = container.querySelector<HTMLInputElement>('input[name="aiEnabled"]')!;
    enabledBox.checked = true;
    const visionSelect = container.querySelector<HTMLSelectElement>('select[name="aiVisionMaxDim"]')!;
    expect(visionSelect.value).toBe('768');
    expect(Array.from(visionSelect.options).map((o) => o.value)).toEqual(['512', '768', '1024', '2048']);
    visionSelect.value = '512';
    const suffixArea = container.querySelector<HTMLTextAreaElement>('textarea[name="aiDescriptionPromptSuffix"]')!;
    suffixArea.value = 'Curatorial tone, max 3 sentences.';

    // Test connection
    const testBtn = container.querySelector<HTMLButtonElement>('[data-ai-test-btn]')!;
    testBtn.click();
    await vi.waitFor(() => expect(testAIConnection).toHaveBeenCalledTimes(1));
    expect(testAIConnection.mock.calls[0]?.[0]).toMatchObject({
      protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-custom-vision',
    });
    const testStatus = container.querySelector<HTMLElement>('[data-ai-test-status]')!;
    await vi.waitFor(() => {
      expect(testStatus.textContent).toContain('claude-sonnet-4-5');
      expect(testStatus.textContent).toContain('120 ms');
    });

    // Save form
    const form = container.querySelector<HTMLFormElement>('[data-ai-settings-form]')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(saveAISettings).toHaveBeenCalledTimes(1));
    expect(saveAISettings.mock.calls[0]?.[0]).toMatchObject({
      enabled: true,
      protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-custom-vision',
      visionMaxDim: 512,
      descriptionPromptSuffix: 'Curatorial tone, max 3 sentences.',
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('generates an artwork description and fills the textarea for user editing', async () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <select name="kind"><option value="painting" selected>Painting</option></select>
      <input name="title" value="Blue Nocturne" />
      <input name="medium" value="Acrylic on canvas" />
      <input name="year" value="2026" />
      <input name="widthCm" value="100" />
      <input name="heightCm" value="80" />
      <input name="depthCm" value="3" />
      <input name="editionSize" value="1" />
      <input name="priceEur" value="1200" />
      ${renderGenerateDescriptionButton(t)}
      <textarea name="description"></textarea>
    `;

    let resolveGenerate!: (val: { description: string; model: string; usedImage: boolean }) => void;
    const generate = vi.fn(
      (_payload: unknown) =>
        new Promise<{ description: string; model: string; usedImage: boolean }>((resolve) => {
          resolveGenerate = resolve;
        }),
    );
    const onSuccess = vi.fn();

    bindGenerateArtworkDescriptionButton({
      form,
      artworkId: '33333333-3333-4333-8333-333333333333',
      primaryAssetId: '22222222-2222-4222-8222-222222222222',
      artistId: '11111111-1111-4111-8111-111111111111',
      locale: 'en',
      t,
      generate,
      onSuccess,
    });

    const btn = form.querySelector<HTMLButtonElement>('[data-ai-generate-description]')!;
    btn.click();

    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.querySelector('.bo-spinner')).not.toBeNull();

    resolveGenerate({
      description: 'Deep cobalt hues evoke a tranquil midnight horizon.',
      model: 'gemini-3.8-flash-medium',
      usedImage: true,
    });

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute('aria-busy')).toBe(false);
    expect(btn.querySelector('.bo-spinner')).toBeNull();

    expect(generate.mock.calls[0]?.[0]).toMatchObject({
      artworkId: '33333333-3333-4333-8333-333333333333',
      artistId: '11111111-1111-4111-8111-111111111111',
      title: 'Blue Nocturne',
      medium: 'Acrylic on canvas',
      priceCents: 120000,
      locale: 'en',
    });

    const textarea = form.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!;
    expect(textarea.value).toBe('Deep cobalt hues evoke a tranquil midnight horizon.');
  });

  it('keeps the Generate with AI button hidden when AI is not configured and shows it when enabled', async () => {
    const formDisabled = document.createElement('form');
    formDisabled.innerHTML = `${renderGenerateDescriptionButton(t, { hidden: true })}<textarea name="description"></textarea>`;
    bindGenerateArtworkDescriptionButton({
      form: formDisabled,
      locale: 'en',
      t,
      checkConfigured: async () => false,
      generate: vi.fn(),
    });
    const btnDisabled = formDisabled.querySelector<HTMLButtonElement>('[data-ai-generate-description]')!;
    await vi.waitFor(() => expect(btnDisabled.hidden).toBe(true));

    const formEnabled = document.createElement('form');
    formEnabled.innerHTML = `${renderGenerateDescriptionButton(t, { hidden: true })}<textarea name="description"></textarea>`;
    bindGenerateArtworkDescriptionButton({
      form: formEnabled,
      locale: 'en',
      t,
      checkConfigured: async () => true,
      generate: vi.fn(),
    });
    const btnEnabled = formEnabled.querySelector<HTMLButtonElement>('[data-ai-generate-description]')!;
    await vi.waitFor(() => expect(btnEnabled.hidden).toBe(false));
  });
});
