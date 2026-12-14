import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:4317' } },
  // Abas já abertas ainda podem importar chunks da compilação anterior.
  // Cada nome tem hash de conteúdo: preservar os arquivos evita quebrar chamadas ao atualizar.
  build: { chunkSizeWarningLimit: 650, emptyOutDir: false },
});
