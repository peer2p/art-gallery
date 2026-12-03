import { describe, expect, it } from 'vitest';
import { renderAlert } from './alert.js';

describe('renderAlert', () => {
  it('renders an info alert with status role and escaped plain-text message', () => {
    const html = renderAlert({
      variant: 'info',
      title: 'Note',
      message: 'Use <app-password> for Gmail.',
    });
    expect(html).toContain('class="ag-alert ag-alert--info"');
    expect(html).toContain('role="status"');
    expect(html).toContain('<div class="ag-alert__title">Note</div>');
    expect(html).toContain('Use &lt;app-password&gt; for Gmail.');
    expect(html).toContain('<svg');
  });

  it('uses role="alert" for warning and danger variants and supports compact mode and trusted html', () => {
    const warn = renderAlert({
      variant: 'warning',
      compact: true,
      html: 'Endpoint: <code>POST /api/webhooks/external-sale</code>',
    });
    expect(warn).toContain('class="ag-alert ag-alert--warning ag-alert--compact"');
    expect(warn).toContain('role="alert"');
    expect(warn).toContain('<code>POST /api/webhooks/external-sale</code>');

    const danger = renderAlert({
      variant: 'danger',
      message: 'Save failed',
    });
    expect(danger).toContain('ag-alert--danger');
    expect(danger).toContain('role="alert"');
  });
});
