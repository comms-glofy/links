// Prerenders index.html from content.json so search engines and AI crawlers read
// the real content without running JavaScript. Used by the GitHub Action.
//   node build.mjs            -> writes _site/ (index.html, content.json, admin.html, llms.txt)
//   node build.mjs --inplace  -> rewrites index.html in the repo
import fs from 'node:fs';
import vm from 'node:vm';

const inplace = process.argv.includes('--inplace');
const tpl = fs.readFileSync('index.html', 'utf8');
const content = JSON.parse(fs.readFileSync('content.json', 'utf8'));

const m = tpl.match(/\/\*RENDER:START\*\/([\s\S]*?)\/\*RENDER:END\*\//);
if (!m) throw new Error('RENDER markers not found in index.html');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(m[1] + ';this.render=render;this.jsonld=jsonld;this.esc=esc;', ctx);

const esc = ctx.esc;
const p = content.profile || {};
const swap = (html, name, inner) => {
  const re = new RegExp(`<!--${name}:START-->[\\s\\S]*?<!--${name}:END-->`);
  if (!re.test(html)) throw new Error(`${name} markers not found`);
  return html.replace(re, () => `<!--${name}:START-->\n${inner}\n<!--${name}:END-->`);
};

let out = tpl;
out = swap(out, 'META', `<title>Glofy · Links · ${esc(p.title)}</title>\n<meta name="description" content="${esc(p.metaDescription || p.intro)}">\n<meta property="og:description" content="${esc(p.metaDescription || p.intro)}">`);
out = swap(out, 'LD', `<script type="application/ld+json">${ctx.jsonld(content)}</script>`);
out = swap(out, 'APP', ctx.render(content));
out = out.replace(/(<script type="application\/json" id="defaults">)[\s\S]*?(<\/script>)/,
  (_, a, b) => a + JSON.stringify(content).replace(/</g, '\\u003c') + b);

if (inplace) {
  fs.writeFileSync('index.html', out);
  console.log('index.html prerendered in place');
} else {
  fs.mkdirSync('_site', { recursive: true });
  fs.writeFileSync('_site/index.html', out);
  fs.copyFileSync('content.json', '_site/content.json');
  if (fs.existsSync('admin.html')) fs.copyFileSync('admin.html', '_site/admin.html');
  const show = (x) => x && x.show !== false;
  const lines = [
    '# Glofy', '', `> ${p.title}. ${p.intro}`, '',
    '## Links',
    ...(content.links || []).filter(show).map((l) => `- [${l.title}](${l.url}): ${l.description}`),
    '', `## ${(content.faq || {}).title || 'FAQ'}`,
    ...((content.faq || {}).items || []).map((x) => `- ${x.q} ${x.a}`),
    '', '## Profiles',
    ...(content.social || []).filter(show).map((s) => `- [${s.name}](${s.url})`),
    ...(show(content.clutch) ? [`- [Clutch rating: ${content.clutch.rating}/5](${content.clutch.url})`] : []),
    '',
  ];
  fs.writeFileSync('_site/llms.txt', lines.join('\n'));
  fs.writeFileSync('_site/robots.txt', 'User-agent: *\nAllow: /\nDisallow: /admin.html\n');
  console.log('_site built');
}
