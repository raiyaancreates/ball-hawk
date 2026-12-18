// Run on deploy: tags every script, stylesheet and module import with the commit, so a browser
// never pairs a new page with an old cached script (Pages lets browsers keep files for 10 minutes).
// Usage: node tools/stamp.mjs <version>
import fs from 'fs';
const v = (process.argv[2] || Date.now().toString(36)).slice(0, 12);
const edit = (f, fn) => { const s = fs.readFileSync(f, 'utf8'), t = fn(s); if (t !== s) fs.writeFileSync(f, t); };
edit('index.html', s => s.replace(/(href="css\/[\w-]+\.css)"/g, `$1?v=${v}"`).replace(/(src="js\/[\w-]+\.js)"/g, `$1?v=${v}"`));
for (const f of fs.readdirSync('js').filter(f => f.endsWith('.js'))) edit('js/' + f, s => s.replace(/(from '\.\/[\w-]+\.js)'/g, `$1?v=${v}'`));
console.log('stamped', v);
