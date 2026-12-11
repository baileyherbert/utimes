import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';

import platforms from './platforms.json' with { type: 'json' };

const expected = platforms.map(({ id }) => `${id}.node`);
const actual = readdirSync('prebuilds', { withFileTypes: true })
	.filter(file => file.isFile() && file.name.endsWith('.node'))
	.map(file => file.name);
const missing = expected.filter(file => !actual.includes(file));
const unexpected = actual.filter(file => !expected.includes(file));
if (missing.length || unexpected.length) {
	throw new Error(`Prebuilds do not match the target list. Missing: ${missing.join(', ')}. Unexpected: ${unexpected.join(', ')}.`);
}
for (const file of expected) {
	if (!statSync(`prebuilds/${file}`).size) throw new Error(`Empty prebuild: ${file}`);
}

mkdirSync('packages', { recursive: true });
const [pack] = JSON.parse(execFileSync(process.execPath, [
	process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', 'packages',
], { encoding: 'utf8' }));
const packed = new Set(pack.files.map(({ path }) => path));
for (const path of ['dist/main.js', 'dist/main.d.ts', ...expected.map(file => `prebuilds/${file}`)]) {
	if (!packed.has(path)) throw new Error(`Package is missing ${path}`);
}
console.log(`packages/${pack.filename} (${pack.size.toLocaleString('en-US')} bytes, ${expected.length} prebuilds)`);
