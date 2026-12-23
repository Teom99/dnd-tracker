// Per run.sh: apre una pagina di test in tempo reale, con WebGL via software, e stampa il DOM a fine prove.
import { launch, startServer, sleep, evalJs, BASE } from '../scripts/cdp.mjs';

const srv = await startServer();
const c = await launch({ quiet: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  await c.send('Page.navigate', { url: `${BASE}test/${process.argv[2]}` });
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    if (await evalJs(c, "/^[✓✗](?! modulo)/.test(document.getElementById('summary')?.textContent ?? '')")) break;
  }
  console.log(await evalJs(c, 'document.body.innerHTML'));
} finally {
  await c.close();
  srv.close();
}
