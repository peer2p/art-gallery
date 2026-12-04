import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import { formatRichTextHtml, sanitizeHtml, type Translator } from '@art-gallery/shared';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface RenderHtmlEditorOptions {
  /** Optional extra action buttons rendered in the same row as the HTML source toggle. */
  actionsHtml?: string;
}

export function renderHtmlEditorField(
  name: string,
  initialHtml: string,
  t: Translator,
  options?: RenderHtmlEditorOptions,
): string {
  return `
    <div class="bo-html-editor" data-html-editor data-field-name="${escapeHtml(name)}">
      <div class="bo-html-editor-bar">
        ${options?.actionsHtml ?? ''}
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-html-toggle-source>
          ${escapeHtml(t('backoffice.htmlEditor.sourceToggle'))}
        </button>
      </div>
      <div class="bo-html-editor-visual" data-html-visual>
        <div class="bo-html-quill-host" data-html-quill></div>
      </div>
      <textarea
        class="bo-html-source"
        name="${escapeHtml(name)}"
        rows="6"
        hidden
        data-html-textarea
      >${escapeHtml(initialHtml)}</textarea>
    </div>
  `;
}

export function normalizeQuillHtml(rawHtml: string): string {
  const cleaned = rawHtml
    .replace(/&nbsp;|\u00a0/gi, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  if (cleaned === '<p><br></p>' || cleaned === '<p></p>' || cleaned === '<p> </p>') {
    return '';
  }
  return sanitizeHtml(cleaned);
}

const editorInserters = new WeakMap<HTMLElement, (text: string) => void>();
const editorSetters = new WeakMap<HTMLElement, (html: string) => void>();

/**
 * Replaces the entire HTML content of a bound HTML editor (syncing both the visual Quill view
 * and the underlying `<textarea>` used for `FormData` submission).
 */
export function setHtmlEditorValue(root: ParentNode, fieldName: string, html: string): boolean {
  const wrapper = root.querySelector<HTMLElement>(`[data-html-editor][data-field-name="${fieldName}"]`);
  if (!wrapper) return false;
  const setter = editorSetters.get(wrapper);
  if (setter) {
    setter(html);
    return true;
  }
  const textarea = wrapper.querySelector<HTMLTextAreaElement>('[data-html-textarea]');
  if (!textarea) return false;
  textarea.value = normalizeQuillHtml(formatRichTextHtml(html));
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
  return true;
}

/**
 * Inserts plain text (e.g. a template placeholder like `{{artistName}}`) at the current cursor
 * position in either the visual Quill editor or the raw HTML source textarea.
 */
export function insertHtmlEditorText(root: ParentNode, fieldName: string, text: string): boolean {
  const wrapper = root.querySelector<HTMLElement>(`[data-html-editor][data-field-name="${fieldName}"]`);
  if (!wrapper) return false;
  const inserter = editorInserters.get(wrapper);
  if (inserter) {
    inserter(text);
    return true;
  }
  const textarea = wrapper.querySelector<HTMLTextAreaElement>('[data-html-textarea]');
  if (!textarea) return false;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  textarea.value = `${textarea.value.slice(0, start)}${text}${textarea.value.slice(end)}`;
  textarea.focus();
  return true;
}

/**
 * Mounts Quill rich-text editors on all `[data-html-editor]` elements inside `root`
 * and keeps their hidden `<textarea>` elements synchronized for native `FormData` submission.
 */
export function bindHtmlEditors(root: ParentNode, t: Translator): void {
  root.querySelectorAll<HTMLElement>('[data-html-editor]').forEach((wrapper) => {
    const visualWrap = wrapper.querySelector<HTMLElement>('[data-html-visual]');
    const quillHost = wrapper.querySelector<HTMLElement>('[data-html-quill]');
    const textarea = wrapper.querySelector<HTMLTextAreaElement>('[data-html-textarea]');
    const toggleBtn = wrapper.querySelector<HTMLButtonElement>('[data-html-toggle-source]');
    if (!visualWrap || !quillHost || !textarea) return;

    let quill: Quill | null = null;
    try {
      quill = new Quill(quillHost, {
        theme: 'snow',
        placeholder: t('backoffice.htmlEditor.placeholder'),
        modules: {
          toolbar: [
            [{ header: [2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],
            [{ list: 'ordered' }, { list: 'bullet' }],
            ['blockquote', 'link'],
            ['clean'],
          ],
        },
      });
    } catch {
      // Graceful fallback (e.g. in minimal test environments without full Range/Selection APIs)
      visualWrap.hidden = true;
      textarea.hidden = false;
      if (toggleBtn) toggleBtn.hidden = true;
      return;
    }

    const initial = normalizeQuillHtml(formatRichTextHtml(textarea.value));
    if (initial) {
      quill.clipboard.dangerouslyPasteHTML(initial);
      textarea.value = initial;
    }

    const syncFromQuill = () => {
      if (!quill) return;
      textarea.value = normalizeQuillHtml(quill.getSemanticHTML());
    };

    quill.on('text-change', syncFromQuill);

    let showingSource = false;

    editorSetters.set(wrapper, (html: string) => {
      const safe = normalizeQuillHtml(formatRichTextHtml(html));
      if (showingSource || !quill) {
        textarea.value = safe;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.focus();
      } else {
        quill.setText('');
        if (safe) {
          quill.clipboard.dangerouslyPasteHTML(safe);
        }
        syncFromQuill();
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        try {
          quill.focus();
        } catch {
          // Ignore focus errors in minimal DOM environments (e.g. jsdom without Range.getBoundingClientRect)
        }
      }
    });

    editorInserters.set(wrapper, (text: string) => {
      if (showingSource || !quill) {
        const start = textarea.selectionStart ?? textarea.value.length;
        const end = textarea.selectionEnd ?? textarea.value.length;
        textarea.value = `${textarea.value.slice(0, start)}${text}${textarea.value.slice(end)}`;
        textarea.focus();
      } else {
        const sel = quill.getSelection(true);
        const index = sel ? sel.index : Math.max(0, quill.getLength() - 1);
        quill.insertText(index, text, 'user');
        quill.setSelection(index + text.length, 0, 'silent');
        syncFromQuill();
      }
    });

    toggleBtn?.addEventListener('click', () => {
      if (!quill) return;
      showingSource = !showingSource;
      if (showingSource) {
        syncFromQuill();
        visualWrap.hidden = true;
        textarea.hidden = false;
        toggleBtn.textContent = t('backoffice.htmlEditor.visualToggle');
      } else {
        const safe = sanitizeHtml(textarea.value);
        quill.setText('');
        if (safe) {
          quill.clipboard.dangerouslyPasteHTML(safe);
        }
        syncFromQuill();
        textarea.hidden = true;
        visualWrap.hidden = false;
        toggleBtn.textContent = t('backoffice.htmlEditor.sourceToggle');
      }
    });
  });
}
