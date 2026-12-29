import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
// layout.html is the source page. "npm run build" turns it into index.html, the finished game.
export default defineConfig({ plugins: [viteSingleFile()], build: { rolldownOptions: { input: 'layout.html' } } });
