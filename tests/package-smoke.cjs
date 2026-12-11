const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const packageDir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const prebuild = process.argv[3];
const { utimes, utimesSync, lutimesSync } = require(packageDir);

/**
 * Exercises the installed package and verifies that the expected addon loaded.
 * Uses only Node 10 syntax and built-ins so older and emulated targets can run it.
 */
async function smoke() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utimes-smoke-'));
	const file = path.join(tmp, 'file');
	const link = path.join(tmp, 'link');
	const timestamp = 946684800123;
	fs.writeFileSync(file, '');
	try {
		utimesSync(file, { mtime: timestamp });
		assert.strictEqual(fs.statSync(file).mtime.getTime(), timestamp);
		await utimes(file, { atime: timestamp });
		assert.strictEqual(fs.statSync(file).atime.getTime(), timestamp);
		await new Promise((resolve, reject) => {
			utimes(file, { mtime: timestamp + 1 }, error => error ? reject(error) : resolve());
		});
		assert.strictEqual(fs.statSync(file).mtime.getTime(), timestamp + 1);

		if (process.platform !== 'win32') {
			fs.symlinkSync(file, link);
			lutimesSync(link, { mtime: timestamp + 2 });
			assert.strictEqual(fs.lstatSync(link).mtime.getTime(), timestamp + 2);
			assert.strictEqual(fs.statSync(file).mtime.getTime(), timestamp + 1);
		}

		const native = Object.keys(require.cache).filter(filename =>
			filename.startsWith(path.join(packageDir, 'prebuilds') + path.sep) && filename.endsWith('.node')
		);
		assert.deepStrictEqual(native.map(filename => path.basename(filename)),
			prebuild === 'fallback' ? [] : [`${prebuild}.node`]);
		console.log(`Verified ${prebuild} on Node ${process.version}`);
	}
	finally {
		if (fs.existsSync(link)) fs.unlinkSync(link);
		fs.unlinkSync(file);
		fs.rmdirSync(tmp);
	}
}

smoke().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
