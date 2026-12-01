// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { bindHtmlEditors, normalizeQuillHtml, renderHtmlEditorField } from './htmlEditor.js';

describe('htmlEditor', () => {
  const t = createTranslator('en');

  it('renders a rich-text editor container with synchronized form textarea', () => {
    const form = document.createElement('form');
    form.innerHTML = renderHtmlEditorField('introHtml', '<p>Welcome to <strong>Meridian</strong></p>', t);
    document.body.appendChild(form);

    bindHtmlEditors(form, t);

    const textarea = form.querySelector<HTMLTextAreaElement>('textarea[name="introHtml"]');
    expect(textarea).not.toBeNull();
    expect(textarea?.value).toContain('Meridian');

    const fd = new FormData(form);
    expect(String(fd.get('introHtml'))).toContain('Meridian');
    form.remove();
  });

  it('replaces non-breaking spaces (&nbsp; and \\u00a0) with regular spaces while preserving inline tag spacing', () => {
    expect(normalizeQuillHtml('<p>Hallo&nbsp;Welt&nbsp;&nbsp;mit\u00a0<strong>Fett</strong>&nbsp;<em>Kursiv</em></p>')).toBe(
      '<p>Hallo Welt mit <strong>Fett</strong> <em>Kursiv</em></p>',
    );
    expect(normalizeQuillHtml('<p>&nbsp;</p>')).toBe('');
    expect(normalizeQuillHtml('<p><br></p>')).toBe('');
  });
});
