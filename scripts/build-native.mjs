import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import platforms from './platforms.json' with { type: 'json' };

const { values } = parseArgs({ options: { target: { type: 'string' }, zigbuild: { type: 'boolean' } } });
const target = values.target ?? rustHost();
const platform = platforms.find(platform => platform.target === target);
if (!platform) throw new Error(`No prebuild configuration for ${target}`);

const cargo = process.env.CARGO ?? 'cargo';
const targetDir = resolve(process.env.CARGO_TARGET_DIR ?? 'target');
const zigTarget = values.zigbuild && platform.glibc ? `${target}.${platform.glibc}` : target;
const env = { ...process.env };
if (platform.id.endsWith('-musl')) {
	// A .node file is loaded into a process that already has a musl runtime.
	if (env.CARGO_ENCODED_RUSTFLAGS) env.CARGO_ENCODED_RUSTFLAGS += '\x1f-C\x1ftarget-feature=-crt-static';
	else {
		delete env.CARGO_ENCODED_RUSTFLAGS;
		env.RUSTFLAGS = [env.RUSTFLAGS, '-C target-feature=-crt-static'].filter(Boolean).join(' ');
	}
}

execFileSync(cargo, [
	values.zigbuild ? 'zigbuild' : 'build', '--locked', '--release',
	'--target', zigTarget, '--target-dir', targetDir,
], { env, stdio: 'inherit' });

const library = platform.id.startsWith('win32-') ? 'utimes.dll'
	: platform.id.startsWith('darwin-') ? 'libutimes.dylib'
		: 'libutimes.so';
mkdirSync('prebuilds', { recursive: true });
const destination = resolve('prebuilds', `${platform.id}.node`);
const temporary = `${destination}.${process.pid}.tmp`;
try {
	copyFileSync(resolve(targetDir, target, 'release', library), temporary);
	renameSync(temporary, destination);
}
finally {
	rmSync(temporary, { force: true });
}
console.log(`Built ${destination}`);

/**
 * Reads the default Rust target for a local build.
 */
function rustHost() {
	const version = execFileSync(process.env.RUSTC ?? 'rustc', ['-vV'], { encoding: 'utf8' });
	const host = /^host: (.+)$/m.exec(version)?.[1];
	if (!host) throw new Error('Could not determine the Rust host target');
	return host;
}
