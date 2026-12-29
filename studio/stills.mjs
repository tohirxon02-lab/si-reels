// node stills.mjs <papka> t1 t2 ...
import { createRequire } from 'node:module'; import fs from 'node:fs'; const { chromium }=createRequire('/opt/node-tools/node_modules/')('playwright');
const [dir,...ts]=process.argv.slice(2);const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});const p=await b.newPage({viewport:{width:1080,height:1920}});p.on('pageerror',e=>console.log('ERR',e.message));
if(fs.existsSync(dir+'/timing.js'))await p.addInitScript({path:dir+'/timing.js'});await p.goto('file://'+process.cwd()+'/'+dir+'/reel.html');await p.evaluate(()=>document.fonts.ready);
for(const [i,t] of ts.entries()){await p.evaluate(t=>seek(t),+t);await p.screenshot({path:`${dir}/s${String(i).padStart(2,'0')}.jpg`,type:'jpeg',quality:92})}await b.close();
