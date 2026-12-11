import { mkdirSync, mkdtempSync, rmSync, statSync, lstatSync, symlinkSync, writeFileSync, utimesSync as fsUtimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { TimeOptions } from '..';

const { utimes, utimesSync, lutimes, lutimesSync } = createRequire(import.meta.url)('..') as typeof import('..');
const supportsBirthTime = process.platform === 'win32' || process.platform === 'darwin';
const birth = 447777200123;
const accessed = 946684800456;
const modified = 946684801789;

let temp: string;
let file: string;

beforeEach(() => {
	temp = mkdtempSync(join(tmpdir(), 'utimes-'));
	file = join(temp, 'file-日🙂.txt');
	writeFileSync(file, '');
});

afterEach(() => rmSync(temp, { recursive: true, force: true }));

const modes = ['sync', 'promise', 'callback'] as const;
type Mode = typeof modes[number];

/**
 * Calls the selected public API and lets each test await completion.
 */
async function change(mode: Mode, paths: string | string[], times: TimeOptions, follow = true): Promise<void> {
	if (mode === 'sync') return (follow ? utimesSync : lutimesSync)(paths, times);
	const update = follow ? utimes : lutimes;
	if (mode === 'promise') return update(paths, times);
	await new Promise<void>((resolve, reject) => {
		expect(update(paths, times, error => {
			if (error) reject(error);
			else resolve();
		})).toBeUndefined();
	});
}

/**
 * Reads the three public timestamps, which Node rounds to whole milliseconds.
 */
function fileTimes(path: string, follow = true) {
	const stat = (follow ? statSync : lstatSync)(path);
	return { atime: stat.atime.getTime(), mtime: stat.mtime.getTime(), btime: stat.birthtime.getTime() };
}

/**
 * Creates a file symlink, allowing Windows environments without the privilege to skip.
 */
function linkTo(target: string, link: string): boolean {
	try {
		symlinkSync(target, link, 'file');
		return true;
	}
	catch (error) {
		if (process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM') return false;
		throw error;
	}
}

describe.each(modes)('%s', mode => {
	test.each(['file', 'directory', 'array'])('sets individual timestamps on a %s', async subject => {
		const directory = join(temp, 'dir');
		mkdirSync(directory);
		const targets = subject === 'file' ? [file] : subject === 'directory' ? [directory] : [file, directory];

		await change(mode, subject === 'array' ? targets : targets[0], {
			atime: new Date(accessed), mtime: modified, btime: birth,
		});

		for (const path of targets) {
			const times = fileTimes(path);
			expect(times.atime).toBe(accessed);
			expect(times.mtime).toBe(modified);
			if (supportsBirthTime) expect(times.btime).toBe(birth);
		}
	});

	test.each([modified, new Date(modified)])('sets all timestamps from %s', async value => {
		await change(mode, file, value);
		const times = fileTimes(file);
		expect(times.atime).toBe(modified);
		expect(times.mtime).toBe(modified);
		if (supportsBirthTime) expect(times.btime).toBe(modified);
	});

	test('preserves the precision of omitted timestamps', async () => {
		// Seed a sub-millisecond access time to distinguish UTIME_OMIT from a
		// JavaScript read/modify/write cycle.
		fsUtimesSync(file, 946684800.123456, 946684800);
		const before = statSync(file, { bigint: true });
		await change(mode, file, { mtime: modified, atime: 0 });
		const after = statSync(file, { bigint: true });
		expect(after.atimeNs).toBe(before.atimeNs);
		expect(after.mtimeNs).toBe(BigInt(modified) * 1_000_000n);
		if (supportsBirthTime) expect(after.birthtimeNs).toBe(before.birthtimeNs);
	});

	test('follows a symlink with utimes and updates the link with lutimes', async ({ skip }) => {
		const link = join(temp, 'link');
		if (!linkTo(file, link)) skip();
		const initialLink = fileTimes(link, false);

		await change(mode, link, { mtime: modified });
		expect(fileTimes(file).mtime).toBe(modified);
		expect(fileTimes(link, false).mtime).toBe(initialLink.mtime);

		const target = fileTimes(file);
		await change(mode, link, { atime: accessed, mtime: birth, btime: birth }, false);
		const times = fileTimes(link, false);
		expect(times.atime).toBe(accessed);
		expect(times.mtime).toBe(birth);
		if (supportsBirthTime) expect(times.btime).toBe(birth);
		expect(fileTimes(file)).toEqual(target);
	});

	test('updates a dangling symlink and reports the missing target when followed', async ({ skip }) => {
		const link = join(temp, 'dangling');
		if (!linkTo(join(temp, 'missing'), link)) skip();

		await change(mode, link, { mtime: modified }, false);
		expect(fileTimes(link, false).mtime).toBe(modified);
		await expect(change(mode, link, { mtime: modified })).rejects.toThrow(`utimes '${link}'`);
	});

	test('stops a batch at the first filesystem error', async () => {
		const missing = join(temp, 'missing');
		const last = join(temp, 'last');
		writeFileSync(last, '');
		const lastTimes = fileTimes(last);
		await expect(change(mode, [file, missing, last], { mtime: modified })).rejects.toThrow(`utimes '${missing}'`);
		expect(fileTimes(file).mtime).toBe(modified);
		expect(fileTimes(last)).toEqual(lastTimes);
	});

	test('validates the entire path array before updating anything', async () => {
		const before = fileTimes(file);
		await expect(change(mode, [file, 'bad\0path'], { mtime: modified })).rejects.toThrow('paths[1] must be a string without null bytes');
		expect(fileTimes(file)).toEqual(before);
	});

	test('returns successfully for empty paths or unchanged timestamps', async () => {
		await change(mode, [], modified);
		await change(mode, join(temp, 'missing'), {});
		await change(mode, join(temp, 'missing'), null);
		await change(mode, join(temp, 'missing'), undefined);
		await change(mode, join(temp, 'missing'), 0);
	});
});

test.each([
	[-1, /positive integer/],
	[1.5, /integer/],
	[NaN, /integer/],
	[Infinity, /must not be more than/],
	[2 ** 48, /must not be more than/],
	[new Date(NaN), /integer/],
	['invalid', /number or Date/],
	[null, /number or Date/],
])('rejects invalid timestamps (%s)', async (value, message) => {
	await expect(utimes(file, { atime: value as number })).rejects.toThrow(message);
});

test('reports the system error and operation for missing files', () => {
	const missing = join(temp, 'missing');
	const message = process.platform === 'win32' ? 'The system cannot find the file specified' : 'No such file or directory';
	expect(() => utimesSync(missing, modified)).toThrow(`${message}, utimes '${missing}'`);
	expect(() => lutimesSync(missing, modified)).toThrow(`${message}, lutimes '${missing}'`);
});

test.skipIf(!supportsBirthTime)('sets only the birth time', () => {
	const before = fileTimes(file);
	utimesSync(file, { btime: birth });
	expect(fileTimes(file)).toEqual({ ...before, btime: birth });
});

test.skipIf(supportsBirthTime)('accepts a birth time on platforms that omit it', async () => {
	const before = fileTimes(file);
	await utimes(file, { btime: birth });
	expect(fileTimes(file)).toEqual(before);
});

test.skipIf(process.platform !== 'win32')('sets timestamps on long Windows paths', () => {
	const directory = join(temp, ...Array.from({ length: 4 }, () => 'Directory-'.repeat(9)));
	mkdirSync(directory, { recursive: true });
	const longPath = join(directory, 'file.txt');
	writeFileSync(longPath, '');

	utimesSync(longPath, { mtime: modified });
	expect(fileTimes(longPath).mtime).toBe(modified);
});
