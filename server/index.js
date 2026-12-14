import { createApp } from './app.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4317);
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !process.env.PUBLIC_ORIGIN?.startsWith('https://')) {
  throw new Error('Para expor fora do PC, configure PUBLIC_ORIGIN com HTTPS e COOKIE_SECURE=true.');
}
const app = createApp({ publicOrigin: process.env.PUBLIC_ORIGIN, dev: process.env.NODE_ENV !== 'production' });
const server = app.listen(port, host, () => console.log(`AltAmino Web: http://${host}:${port} (experimental)`));
server.on('error', error => { console.error('Não foi possível iniciar:', error.code); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  app.locals.dispose();
  server.close(() => process.exit(0));
});
