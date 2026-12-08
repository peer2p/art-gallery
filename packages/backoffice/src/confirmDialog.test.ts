// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { confirmAction, confirmDelete, openConfirmDialog } from './confirmDialog.js';

describe('@art-gallery/backoffice confirmDialog', () => {
  it('opens an accessible native modal dialog with autofocus on Cancel and resets returnValue on close', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const dialog = openConfirmDialog({
      title: 'Delete item?',
      body: 'This cannot be undone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      idPrefix: 'bo-test-confirm',
      onConfirm,
      onCancel,
    });

    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.className).toBe('bo-confirm-dialog');
    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.getAttribute('aria-labelledby')).toBe('bo-test-confirm-title');
    expect(dialog.getAttribute('aria-describedby')).toBe('bo-test-confirm-body');
    expect(dialog.getAttribute('role')).toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBeNull();
    expect(dialog.querySelector('h1')?.id).toBe('bo-test-confirm-title');

    const cancelBtn = dialog.querySelector<HTMLButtonElement>('[data-confirm-cancel]');
    const acceptBtn = dialog.querySelector<HTMLButtonElement>('[data-confirm-accept]');
    expect(cancelBtn?.hasAttribute('autofocus')).toBe(true);
    expect(acceptBtn?.classList.contains('bo-btn--danger')).toBe(true);

    // Dismissing via Esc (empty returnValue) invokes onCancel and removes dialog
    dialog.returnValue = '';
    dialog.dispatchEvent(new Event('close'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
    expect(dialog.returnValue).toBe('');
  });

  it('resolves confirmAction to true on confirm and false on cancel', async () => {
    const confirmedPromise = confirmAction({
      title: 'Confirm?',
      body: 'Proceed with action.',
      confirmLabel: 'Yes',
      cancelLabel: 'No',
      variant: 'primary',
    });

    const confirmDialog = document.body.querySelector<HTMLDialogElement>('dialog.bo-confirm-dialog');
    expect(confirmDialog).not.toBeNull();
    expect(confirmDialog?.querySelector('[data-confirm-accept]')?.classList.contains('bo-btn--primary')).toBe(true);
    confirmDialog!.returnValue = 'confirm';
    confirmDialog!.dispatchEvent(new Event('close'));
    await expect(confirmedPromise).resolves.toBe(true);

    const cancelledPromise = confirmAction({
      title: 'Confirm?',
      body: 'Proceed with action.',
      confirmLabel: 'Yes',
      cancelLabel: 'No',
    });

    const cancelDialog = document.body.querySelector<HTMLDialogElement>('dialog.bo-confirm-dialog');
    expect(cancelDialog).not.toBeNull();
    cancelDialog!.returnValue = 'cancel';
    cancelDialog!.dispatchEvent(new Event('close'));
    await expect(cancelledPromise).resolves.toBe(false);
  });

  it('renders localized delete confirmation messages with escaped item labels or generic fallback', async () => {
    const tDe = createTranslator('de');
    const p1 = confirmDelete({ label: '<b>Sommerausstellung</b>', t: tDe });
    const d1 = document.body.querySelector<HTMLDialogElement>('dialog.bo-confirm-dialog')!;
    expect(d1.querySelector('h1')?.textContent?.trim()).toBe('Eintrag löschen?');
    expect(d1.querySelector('.bo-confirm-body p')?.textContent).toContain('<b>Sommerausstellung</b>');
    expect(d1.querySelector('.bo-confirm-body b')).toBeNull();
    d1.returnValue = 'cancel';
    d1.dispatchEvent(new Event('close'));
    await expect(p1).resolves.toBe(false);

    const tEn = createTranslator('en');
    const p2 = confirmDelete({ label: '', t: tEn });
    const d2 = document.body.querySelector<HTMLDialogElement>('dialog.bo-confirm-dialog')!;
    expect(d2.querySelector('h1')?.textContent?.trim()).toBe('Delete entry?');
    expect(d2.querySelector('.bo-confirm-body p')?.textContent).toBe(
      tEn('backoffice.confirmDelete.bodyGeneric'),
    );
    d2.returnValue = 'confirm';
    d2.dispatchEvent(new Event('close'));
    await expect(p2).resolves.toBe(true);
  });
});
