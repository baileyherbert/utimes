type Paths = string | string[];
type Callback = (error?: Error) => void;

/**
 * A Unix timestamp in milliseconds, a Date, or individual timestamps.
 * Zero and undefined leave the corresponding timestamp alone.
 */
export type TimeOptions = Date | number | null | undefined | {
	/**
	 * The birth time in milliseconds.
	 */
	btime?: Date | number;

	/**
	 * The modification time in milliseconds.
	 */
	mtime?: Date | number;

	/**
	 * The access time in milliseconds.
	 */
	atime?: Date | number;
};

type Times = [birth: number, modified: number, accessed: number];

type NativeBinding = {
	setTimes(paths: string[], ...args: [...Times, followLinks: boolean]): Promise<void>;
	setTimesSync(paths: string[], ...args: [...Times, followLinks: boolean]): void;
};

let binding: NativeBinding | null | undefined;

/**
 * Updates timestamps on files and directories, following symbolic links.
 * Returns a promise when called without a callback.
 */
export function utimes(path: Paths, options: TimeOptions): Promise<void>;
export function utimes(path: Paths, options: TimeOptions, callback: Callback): void;
export function utimes(path: Paths, options: TimeOptions, callback?: Callback): Promise<void> | void {
	return invoke(path, options, true, callback);
}

/**
 * Synchronously updates timestamps on files and directories, following symbolic links.
 */
export function utimesSync(path: Paths, options: TimeOptions): void {
	updateSync(path, options, true);
}

/**
 * Updates timestamps on the symbolic link itself when the path ends in a link.
 * Returns a promise when called without a callback.
 */
export function lutimes(path: Paths, options: TimeOptions): Promise<void>;
export function lutimes(path: Paths, options: TimeOptions, callback: Callback): void;
export function lutimes(path: Paths, options: TimeOptions, callback?: Callback): Promise<void> | void {
	return invoke(path, options, false, callback);
}

/**
 * Synchronously updates timestamps on the symbolic link itself when the path ends in a link.
 */
export function lutimesSync(path: Paths, options: TimeOptions): void {
	updateSync(path, options, false);
}

/**
 * Converts synchronous validation failures to promise rejections in promise mode.
 */
function invoke(paths: Paths, options: TimeOptions, followLinks: boolean, callback?: Callback) {
	if (typeof callback === 'function') {
		update(paths, options, followLinks, callback);
		return;
	}

	return new Promise<void>((resolve, reject) => {
		update(paths, options, followLinks, error => error === undefined ? resolve() : reject(error));
	});
}

/**
 * Queues a native batch or falls back to the asynchronous Node filesystem API.
 */
function update(paths: Paths, options: TimeOptions, followLinks: boolean, callback: Callback): void {
	if (typeof process === 'undefined') return callback();

	const targets = normalizePaths(paths);
	const times = normalizeTimes(options);
	if (!targets.length || !times.some(Boolean)) return callback();

	const native = loadBinding();
	const operation = native
		? native.setTimes(targets, ...times, followLinks)
		: updateFallback(targets, times, followLinks);

	// Schedule the callback outside the promise chain so a callback exception
	// reaches Node as an uncaught exception, like a native or fs callback.
	void operation.then(
		() => process.nextTick(callback),
		error => process.nextTick(callback, error)
	);
}

/**
 * Applies a native batch or updates each path with the synchronous Node filesystem API.
 */
function updateSync(paths: Paths, options: TimeOptions, followLinks: boolean): void {
	if (typeof process === 'undefined') return;

	const targets = normalizePaths(paths);
	const times = normalizeTimes(options);
	if (!targets.length || !times.some(Boolean)) return;

	const native = loadBinding();
	if (native) {
		native.setTimesSync(targets, ...times, followLinks);
		return;
	}

	const [, mtime, atime] = times;
	if (!mtime && !atime) return;

	const fs = require('fs') as typeof import('fs');
	const stat = followLinks ? fs.statSync : fs.lstatSync;
	const set = followLinks ? fs.utimesSync : fs.lutimesSync;
	for (const path of targets) {
		const current = !mtime || !atime ? stat(path) : undefined;
		set(path, (atime || current!.atimeMs) / 1000, (mtime || current!.mtimeMs) / 1000);
	}
}

/**
 * Updates access and modification times when a native prebuild is unavailable.
 */
async function updateFallback(paths: string[], [, mtime, atime]: Times, followLinks: boolean): Promise<void> {
	if (!mtime && !atime) return;

	const fs = require('fs') as typeof import('fs');
	const { promisify } = require('util') as typeof import('util');
	const stat = promisify(followLinks ? fs.stat : fs.lstat);
	const set = promisify(followLinks ? fs.utimes : fs.lutimes);
	for (const path of paths) {
		const current = !mtime || !atime ? await stat(path) : undefined;
		await set(path, (atime || current!.atimeMs) / 1000, (mtime || current!.mtimeMs) / 1000);
	}
}

/**
 * Loads the bundled binary matching the running Node executable.
 */
function loadBinding(): NativeBinding | null {
	if (binding !== undefined) return binding;

	const fs = require('fs') as typeof import('fs');
	const path = require('path') as typeof import('path');
	if (process.arch === 'ppc64' && (require('os') as typeof import('os')).endianness() === 'BE') {
		return binding = null;
	}
	const libc = process.platform === 'linux' ? linuxLibc(fs) : '';
	const platform = [process.platform, process.arch, libc].filter(Boolean).join('-');
	const filename = path.join(__dirname, '..', 'prebuilds', `${platform}.node`);
	binding = fs.existsSync(filename) ? require(filename) as NativeBinding : null;
	return binding;
}

/**
 * Identifies musl from the libraries mapped into the current Linux process.
 */
function linuxLibc(fs: typeof import('fs')): 'musl' | 'gnu' {
	const musl = /\b(?:ld-musl-|libc\.musl-)/;
	try {
		return musl.test(fs.readFileSync('/proc/self/maps', 'utf8')) ? 'musl' : 'gnu';
	}
	catch {
		// A Linux sandbox may leave /proc unmounted.
		const report = process.report?.getReport() as { sharedObjects?: string[] } | undefined;
		return report?.sharedObjects?.some(object => musl.test(object)) ? 'musl' : 'gnu';
	}
}

/**
 * Validates all paths before changing any timestamps.
 */
function normalizePaths(paths: Paths): string[] {
	if (typeof paths === 'string') {
		assertPath('path', paths);
		return [paths];
	}
	if (!Array.isArray(paths)) throw new Error('Path must be a string or array');

	for (let i = 0; i < paths.length; i++) {
		assertPath(`paths[${i}]`, paths[i]);
	}
	return paths;
}

/**
 * Rejects values that cannot be passed to a filesystem operation.
 */
function assertPath(key: string, value: unknown): void {
	if (typeof value !== 'string') throw new Error(`${key} must be a string`);
	if (!value.length) throw new Error(`${key} must not be empty`);
	if (value.includes('\0')) throw new Error(`${key} must be a string without null bytes`);
}

/**
 * Converts timestamps to the integer millisecond values used by the binding.
 */
function normalizeTimes(options: TimeOptions): Times {
	if (typeof options === 'number' || options instanceof Date) {
		options = { btime: options, mtime: options, atime: options };
	}
	if (options == null) return [0, 0, 0];
	if (typeof options !== 'object') throw new Error('Options must be an object');

	return [
		normalizeTime('btime', options.btime),
		normalizeTime('mtime', options.mtime),
		normalizeTime('atime', options.atime),
	];
}

/**
 * Validates the supported 48-bit timestamp range and accepts Date-like values.
 */
function normalizeTime(key: string, input: unknown): number {
	if (input === undefined) return 0;
	let time: unknown = input;
	if (input !== null && typeof input === 'object' && 'getTime' in input && typeof input.getTime === 'function') {
		time = input.getTime();
	}
	else if (typeof input !== 'number') {
		throw new Error(`${key} must be a number or Date`);
	}

	if (time === undefined) return 0;
	if (typeof time !== 'number') throw new Error(`${key} must be a number or undefined`);
	if (Math.floor(time) !== time) throw new Error(`${key} must be an integer`);
	if (time < 0) throw new Error(`${key} must be a positive integer`);
	const max = 2 ** 48 - 1;
	if (time > max) throw new Error(`${key} must not be more than ${max}`);
	return time;
}
