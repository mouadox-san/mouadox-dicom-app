import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Le chargeur DICOM lance un « worker » : Vite ne doit pas le pré-assembler.
  optimizeDeps: {
    exclude: ['@cornerstonejs/dicom-image-loader'],
    include: ['dicom-parser'],
  },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  server: { host: '127.0.0.1', port: 5180 },
});
