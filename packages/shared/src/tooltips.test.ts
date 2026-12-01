// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { initGlobalTooltips, setTooltip, upgradeTitleToTippy } from './tooltips.js';

describe('shared Tippy.js global tooltips', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('upgrades native title attributes to data-tippy-content and preserves aria-label', () => {
    const btn = document.createElement('button');
    btn.setAttribute('title', 'Delete artwork');

    const upgraded = upgradeTitleToTippy(btn);
    expect(upgraded).toBe(true);
    expect(btn.hasAttribute('title')).toBe(false);
    expect(btn.dataset.tippyContent).toBe('Delete artwork');
    expect(btn.getAttribute('aria-label')).toBe('Delete artwork');
  });

  it('initializes global delegation and upgrades dynamically added elements on mouseover', () => {
    const existing = document.createElement('button');
    existing.title = 'Initial tooltip';
    document.body.appendChild(existing);

    const destroy = initGlobalTooltips(document.body);
    expect(existing.dataset.tippyContent).toBe('Initial tooltip');
    expect(existing.hasAttribute('title')).toBe(false);

    const dynamicBtn = document.createElement('button');
    dynamicBtn.title = 'Dynamic action';
    document.body.appendChild(dynamicBtn);

    dynamicBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(dynamicBtn.dataset.tippyContent).toBe('Dynamic action');
    expect(dynamicBtn.hasAttribute('title')).toBe(false);

    setTooltip(dynamicBtn, 'Updated action');
    expect(dynamicBtn.dataset.tippyContent).toBe('Updated action');

    destroy();
  });
});
