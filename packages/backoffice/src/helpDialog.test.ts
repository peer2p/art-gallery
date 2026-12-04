// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { bindHelpTriggers, openHelpDialog, renderHelpButton, type HelpTopic } from './helpDialog.js';

describe('helpDialog', () => {
  const tDe = createTranslator('de');

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders a help trigger button and opens a localized native dialog on click', () => {
    const container = document.createElement('div');
    container.innerHTML = renderHelpButton('galleries', tDe);
    document.body.appendChild(container);
    bindHelpTriggers(container, tDe);

    const btn = container.querySelector<HTMLButtonElement>('[data-open-help="galleries"]')!;
    expect(btn).not.toBeNull();
    btn.click();

    const dialog = document.querySelector<HTMLDialogElement>('dialog.bo-help-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('closedby')).toBe('any');
    expect(dialog?.querySelector('h1')?.textContent).toBe(tDe('backoffice.help.galleries.title'));
    expect(dialog?.querySelectorAll('.bo-help-list li').length).toBeGreaterThanOrEqual(2);
  });

  it('provides localized help content for every editor topic', () => {
    const topics: HelpTopic[] = [
      'gallerists',
      'exhibitions',
      'galleries',
      'artists',
      'artworks',
      'frames',
      'pedestals',
      'decorations',
      'textures',
      'inquiries',
      'subscribers',
      'editor3d',
      'imageEditor',
    ];
    for (const topic of topics) {
      const dialog = openHelpDialog(topic, tDe);
      expect(dialog.querySelector('h1')?.textContent?.trim().length).toBeGreaterThan(0);
      expect(dialog.querySelector('.bo-help-intro')?.textContent?.trim().length).toBeGreaterThan(0);
      expect(dialog.querySelectorAll('.bo-help-list li').length).toBeGreaterThan(0);
      dialog.remove();
    }
  });
});
