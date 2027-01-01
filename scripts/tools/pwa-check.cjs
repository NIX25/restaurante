// Comprueba que el sitio publicado se puede instalar como app (criterios de Chromium, el motor de
// Chrome y Brave) y que el manifiesto no tiene errores. Sin ventana. Herramienta fuera del build:
//   node scripts/tools/pwa-check.cjs <ruta a node_modules/playwright> [url]
// (cualquier instalación de Playwright con Chromium sirve).
/* eslint-disable */
const { chromium } = require(process.argv[2]);
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(process.argv[3] ?? 'https://nix25.github.io/negocios/', {
    waitUntil: 'networkidle',
  });
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  console.log('manifiesto:', manifest.url, 'errores:', JSON.stringify(manifest.errors));
  const inst = await cdp.send('Page.getInstallabilityErrors');
  console.log(
    'instalable:',
    inst.installabilityErrors.length === 0 ? 'SI' : JSON.stringify(inst.installabilityErrors),
  );
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
