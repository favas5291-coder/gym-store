import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { verifyIconHead, verifyLauncherManifest } from './verify-favicon-build.mjs';

const site = 'https://www.gymdrobe.com/';
const files = ['favicon.ico', ...[16,32,48,96].map(n => 'favicon-'+n+'x'+n+'.png'),
  'apple-touch-icon.png','android-chrome-192x192.png','android-chrome-512x512.png',
  'brand/external/gymdrobe-maskable-512.png','site.webmanifest','robots.txt'];
const rows = [];
async function check(path, apex = false) {
  const url = (apex ? 'https://gymdrobe.com/' : site) + path;
  const row = {url};
  rows.push(row);
  for (let attempt=1; attempt<=3; attempt++) {
    row.attempt = attempt;
    try {
      const response = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(15000),
        headers:{'cache-control':'no-cache'}});
      row.status = response.status;
      row.mime = response.headers.get('content-type');
      row.cache = response.headers.get('cache-control');
      if (apex) {
        assert.ok([301,308].includes(row.status),'Expected permanent redirect');
        assert.equal(response.headers.get('location'),site+path);
      } else {
        assert.equal(row.status,200);
        assert.doesNotMatch(response.headers.get('x-robots-tag')||'',/noindex|noimageindex|none/i);
        const bytes = Buffer.from(await response.arrayBuffer());
        row.bytes = bytes.length;
        if (!path) {
          assert.match(row.mime,/^text\/html/i);
          const html = bytes.toString();
          verifyIconHead(html,'index.html');
          assert.equal(html.match(/<link rel="canonical"[^>]*>/gi)?.length,1);
          assert.ok(html.includes('<link rel="canonical" href="'+site+'"'));
          assert.doesNotMatch(html,/<meta[^>]+name="(?:robots|googlebot)"[^>]+(?:noindex|none)/i);
        } else {
          const source = await readFile(new URL('../public/'+path,import.meta.url));
          assert.ok(bytes.equals(source),'Live file differs from approved file');
          if(path.endsWith('.png')) assert.match(row.mime,/^image\/png\b/i);
          if(path.endsWith('.ico')) assert.match(row.mime,/^image\/(x-icon|vnd.microsoft.icon)\b/i);
          if(path==='site.webmanifest') verifyLauncherManifest(JSON.parse(bytes));
          if(path==='robots.txt') {
            assert.match(row.mime,/^text\/plain/i);
            assert.deepEqual(bytes.toString().split(/\r?\n/).filter(x=>/^(user-agent|allow|disallow):/i.test(x)),
              ['User-agent: *','Allow: /','Disallow: /api/']);
          }
        }
      }
      delete row.error;
      return;
    } catch(error) {
      row.error = String(error.message).slice(0,180);
      if (attempt<3) await new Promise(resolve=>setTimeout(resolve,attempt*3000));
    }
  }
}
const queue = ['',...files].map(p=>[p]).concat(['','favicon.ico','favicon-96x96.png','robots.txt'].map(p=>[p,true]));
await Promise.all(Array.from({length:4}, async()=>{while(queue.length) await check(...queue.shift())}));
const failures=rows.filter(r=>r.error);
const report={checked:new Date().toISOString(),googleSearchDisplay:'Unverified',checks:rows};
await writeFile('search-icon-report.json',JSON.stringify(report,null,2));
console.table(rows.map(({url,status,attempt,error})=>({url,status,attempt,error})));
if(process.env.GITHUB_STEP_SUMMARY) {
  const {appendFile}=await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY,
    '## GymDrobe search icons\n'+(rows.length-failures.length)+' of '+rows.length+' public checks passed. Google display remains unverified.\n\n'+
    rows.map(r=>'- '+(r.error?'Review':r.attempt>1?'Recovered':'Passed')+' · '+r.url+' · '+(r.status||'network error')).join('\n'));
}
if(failures.length) process.exitCode=1;
