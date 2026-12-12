// Stdlib-only DESIGN.md snapshot of authored semantic roles. No package/install/network.
import { readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const source = new URL('../src/app/globals.css', import.meta.url);
const target = new URL('../DESIGN.md', import.meta.url);
const prefix = '';
const keys = 'background foreground workspace-background card card-foreground popover popover-foreground primary primary-foreground secondary secondary-foreground muted muted-foreground accent accent-foreground destructive destructive-foreground border input ring sidebar sidebar-foreground sidebar-accent sidebar-accent-foreground sidebar-border'.split(' ');
const sizes = 'control-height field-height touch-target-height table-header-height table-row-height table-cell-padding-inline shell-header-height shell-header-height-mobile shell-logo-size shell-menu-height'.split(' ');
const name = 'TIPS Dashboard';
const quote = JSON.stringify;
const css = readFileSync(source,'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
function decl(block,key) {
  const m = block.match(new RegExp('^\\s*--'+prefix+key+':\\s*([^;]+);','m'));
  return m?.[1]?.trim();
}
const light = css.match(/(?:^|\n):root\s*\{([^{}]*)\}/)?.[1];
const dark = css.match(/(?:^|\n)\.dark(?:,\s*\[data-theme="dark"\])?\s*\{([^{}]*)\}/)?.[1];
if (!light || !dark) throw new Error('Missing theme token blocks');
function value(block,key,chain = []) {
  if (chain.includes(key)) throw new Error('CSS token cycle: '+key);
  const v=decl(block,key)??decl(light,key);
  if (!v) throw new Error('Missing CSS token: '+key);
  const ref=v.match(/^var\(--([\w-]+)\)$/)?.[1];
  return ref && ref.startsWith(prefix) ? value(block,ref.slice(prefix.length),[...chain,key]) : v;
}
const font = value(light,'font-sans-stack').split(',')[0].replaceAll('"','');
const y=['---','version: alpha', 'name: '+quote(name),'description: '+quote('Existing TIPS operational design; generated semantic token snapshot.'),'colors:'];
for (const [theme,block] of [['light',light],['dark',dark]]) {
  y.push('  '+theme+':',...keys.map(k=>'    '+k+': '+quote(value(block,k))));
}
y.push('typography:','  ui:', '    fontFamily: '+quote(font),'    fontSize: 14px','    fontWeight: 400','    lineHeight: 20px');
y.push('  heading-desktop:','    fontFamily: '+quote(font),'    fontSize: 22px','    fontWeight: 600','    lineHeight: 28px','  heading-mobile:','    fontFamily: '+quote(font),'    fontSize: 18px','    fontWeight: 600','    lineHeight: 26px');
y.push('rounded:',...['control','surface','overlay'].map(k=>'  '+k+': '+value(light,'radius-'+k)));
y.push('spacing:',...sizes.map(k=>'  '+k+': '+value(light,k)));
y.push('motion:');
for (const [k,easing] of [['control','control'],['dialog','spatial']]) {
  y.push('  '+k+':','    duration: '+value(light,'motion-duration-'+k),'    timingFunction: '+quote(value(light,'motion-easing-'+easing)));
}
y.push('components:', '  primary-button:', '    backgroundColor: "{colors.light.primary}"','    textColor: "{colors.light.primary-foreground}"','    rounded: "{rounded.control}"','  surface:', '    backgroundColor: "{colors.light.card}"','    textColor: "{colors.light.card-foreground}"','    rounded: "{rounded.surface}"','---');
const expected=y.join('\n')+'\n';
const prior=readFileSync(target,'utf8');
const existing=prior.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0]??'';
if (process.argv.includes('--write')) writeFileSync(target,expected+prior.slice(existing.length));
else if (existing!==expected) {
  console.error('DESIGN.md does not match authored design tokens. Run node scripts/verify-design-tokens.mjs --write; review the token diff.');
  process.exitCode=1;
} else console.log('DESIGN.md snapshot matches '+resolve(source.pathname).split('/src/').at(-1)+' (two token palettes; no UI/runtime change)');
