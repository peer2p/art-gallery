import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-lib',
    sourcemap: true,
    lib: {
      entry: resolve(__dirname, 'src/web-component.ts'),
      name: 'ArtGalleryElement',
      fileName: (format) => `art-gallery-element.${format}.js`,
      formats: ['es', 'umd'],
    },
  },
});
