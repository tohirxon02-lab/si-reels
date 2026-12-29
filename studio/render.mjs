// node render.mjs <papka>  → <papka>/video.mp4 (ovozsiz). reel.html ichida window.seek(t) va timing.js'da window.T bo'lishi kerak.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import { spawn, execFileSync } from 'node:child_process';
const { chromium } = createRequire('/opt/node-tools/node_modules/')('playwright');
const dir = process.argv[2], FPS = 30, N = 2;
const dur = JSON.parse(/window\.T=(\[[^\]]*\])/.exec(fs.readFileSync(dir + '/timing.js', 'utf8'))[1]).at(-1);
const total = Math.round(dur * FPS), b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const part = async (n) => {
  const from = Math.floor(total * n / N), to = Math.floor(total * (n + 1) / N), out = `${dir}/p${n}.mp4`, tmp = `${dir}/p${n}.tmp.mp4`;
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } }); await p.addInitScript({ path: dir + '/timing.js' });
  await p.goto('file://' + process.cwd() + '/' + dir + '/reel.html'); await p.evaluate(() => document.fonts.ready);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', FPS, '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-g', '30', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709', '-threads', '1', tmp].map(String), { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = from; f < to; f++) { await p.evaluate((t) => seek(t), f / FPS); const j = await p.screenshot({ type: 'jpeg', quality: 92 }); if (!ff.stdin.write(j)) await new Promise((r) => ff.stdin.once('drain', r)); }
  ff.stdin.end(); const code = await new Promise((r) => ff.on('close', r)); if (code) throw new Error('ffmpeg ' + code); fs.renameSync(tmp, out);
};
await Promise.all([...Array(N).keys()].map(part)); await b.close();
fs.writeFileSync(dir + '/l.txt', [...Array(N).keys()].map((n) => `file 'p${n}.mp4'`).join('\n'));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-i', dir + '/l.txt', '-c', 'copy', dir + '/video.mp4']);
for (const n of Array(N).keys()) fs.unlinkSync(`${dir}/p${n}.mp4`); fs.unlinkSync(dir + '/l.txt'); console.log('video.mp4', total, 'kadr,', dur, 's');
