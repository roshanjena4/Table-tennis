import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build can be hosted from any sub-folder.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 5500 },
  server:{
    host :true,
    port:3000
  }
});
