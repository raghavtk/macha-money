import { startApp } from './src/app.js';

const port = Number(process.env.PORT) || 2027;

try {
  const app = await startApp({ port });
  const { tv, host, phones } = app.links();
  console.log(`
  ${app.session.content?.title ?? 'The quiz'} is running.

  TV      ${tv}
  Host    ${host}
  Phones  ${app.session.buzzers ? phones ?? 'No Wi-Fi found. You can still play with keys 1 to 4 on the host screen.' : 'Off. You can turn them on from the host screen.'}

  Leave this window open. Ctrl+C stops the game, and starting it again picks up where you were.
`);
  const quit = async () => {
    await app.stop();
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`\nPort ${port} is taken, so the game is probably already running in another window.\nClose that one, or start this one on another port:  $env:PORT=2028; node server.js\n`);
    process.exit(1);
  }
  throw error;
}
