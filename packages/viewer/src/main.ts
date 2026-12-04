import 'tippy.js/dist/tippy.css';
import './styles.css';
import { createTranslator, detectBrowserLocale, initGlobalTooltips } from '@art-gallery/shared';
import { registerArtGalleryElement } from './web-component.js';
import { renderExhibitionDirectory } from './ui/ExhibitionDirectory.js';

registerArtGalleryElement();
initGlobalTooltips(document.body);

const locale = detectBrowserLocale();
const t = createTranslator(locale);
document.documentElement.lang = locale;
document.title = t('common.appName');

const appEl = document.querySelector<HTMLDivElement>('#app');

function navigate(path: string): void {
  window.history.pushState({}, '', path);
  void renderRoute();
}

async function renderRoute(): Promise<void> {
  if (!appEl) return;
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/') {
    document.body.style.overflow = 'auto';
    await renderExhibitionDirectory(appEl, '', t, (slug) => navigate(`/${slug}`));
    return;
  }

  if (pathname === '/backoffice' || pathname.startsWith('/backoffice/')) {
    window.location.href = `${window.location.origin}/backoffice/`;
    return;
  }

  document.body.style.overflow = 'hidden';
  const slug = pathname.slice(1);
  appEl.innerHTML = `<art-gallery exhibition="${slug}" locale="${locale}" update-seo="true"></art-gallery>`;

  appEl.querySelector<HTMLAnchorElement>('[data-back-dir]')?.addEventListener('click', (e) => {
    e.preventDefault();
    navigate('/');
  });
}

window.addEventListener('popstate', () => {
  void renderRoute();
});

void renderRoute();
