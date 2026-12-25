import fs from 'node:fs/promises';
import path from 'node:path';

const srcDir = path.resolve('astroneer-companion');
const outFile = path.resolve('Astroneer产业链助手.html');
const [html, css, data, app] = await Promise.all([
  fs.readFile(path.join(srcDir, 'index.html'), 'utf8'),
  fs.readFile(path.join(srcDir, 'app.css'), 'utf8'),
  fs.readFile(path.join(srcDir, 'data.js'), 'utf8'),
  fs.readFile(path.join(srcDir, 'app.js'), 'utf8'),
]);
const safeData = data.replace(/<\/script/gi, () => '<\\/script');
const safeApp = app.replace(/<\/script/gi, () => '<\\/script');
// Function replacers are required here: app.js contains "$&" in a string-replace call.
let out = html.replace(
  '<link rel="stylesheet" href="app.css">',
  () => `<style>\n${css}\n</style>`,
);
out = out.replace(
  '<script src="data.js"></script>',
  () => `<script>\n${safeData}\n</script>`,
);
out = out.replace(
  '<script src="app.js"></script>',
  () => `<script>\n${safeApp}\n</script>`,
);
out = out.replace(
  '<!doctype html>',
  () => '<!doctype html>\n<!-- Standalone offline build of Astroneer 产业链助手. Source: astroneer-companion/. -->',
);
for (const needle of ['src="data.js"', 'src="app.js"', 'href="app.css"']) {
  if (out.includes(needle)) throw new Error('Bundle still references external source files: ' + needle);
}
await fs.writeFile(outFile, out, 'utf8');
console.log('wrote', outFile, (Buffer.byteLength(out) / 1024).toFixed(1) + ' KB');
