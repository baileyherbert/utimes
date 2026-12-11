# utimes

`utimes` changes the creation time (`btime`), modification time (`mtime`), and access time (`atime`) of files, directories, and symlinks. It uses a Rust addon through Node-API and supports Node.js 10.2 and later.

## Install

```sh
npm install utimes
```

The npm tarball contains all prebuilt addons. The package loads the matching binary on first use and has zero runtime dependencies or install scripts.

| Operating system | Prebuilt architectures |
| --- | --- |
| macOS | x64, arm64 |
| Windows | x64, arm64, ia32 |
| Linux (glibc) | x64, arm64, armv7 hard-float, ia32, ppc64le, s390x, riscv64 |
| Linux (musl / Alpine) | x64, arm64, armv7 hard-float |
| FreeBSD | x64, arm64 |

The Linux builds target glibc 2.17 on x64, ia32, arm64, and armv7, 2.19 on ppc64le, 2.20 on s390x, and 2.29 on riscv64. Each build also requires a Node.js executable for its architecture.

When a prebuild is missing, the package uses Node's filesystem API for `atime` and `mtime`. Changing symlink timestamps through this fallback requires Node.js 14.5 or newer. Setting `btime` is supported by the macOS and Windows addons, subject to the underlying filesystem.

## Usage

Pass a Unix timestamp in milliseconds, a `Date`, or an object with individual times. Omit a timestamp or pass `0` to keep its current value. Each function accepts a path or an array of paths. Path arrays are processed in order and stop at the first error.

```ts
import { utimes, utimesSync, lutimes, lutimesSync } from 'utimes';

await utimes('/path/to/file', 447775200000);
await utimes(['/path/to/file', '/path/to/directory'], { mtime: new Date() });
utimesSync('/path/to/file', { atime: 946684800000 });

await lutimes('/path/to/symlink', { mtime: 946684800000 });
lutimesSync('/path/to/symlink', { btime: 447775200000 });

utimes('/path/to/file', { mtime: 946684800000 }, error => {
    if (error) console.error(error);
});
```

`utimes` and `utimesSync` follow symlinks. `lutimes` and `lutimesSync` update the link itself when the final path component is a link. Native filesystem errors include the operation and the path.

## Development

Use Node.js 24, Rust 1.88 or newer, and a linker for the host platform. The package has no runtime environment variables.

```sh
npm ci
npm run dev
```

`npm run dev` builds the local addon and TypeScript wrapper, then opens Vitest in watch mode. Run `npm run build && npm test` for a one-off build and test run.

GitHub Actions builds the platform matrix, verifies native loading, and assembles one `npm-package` artifact. With all prebuilds present in `prebuilds/`, `npm run pack:release` creates the same tarball in `packages/`. [Workflow](.github/workflows/ci.yml) · [Platform matrix](scripts/platforms.json)

To prepare a versioned tarball, manually run the workflow on a `vX.Y.Z` tag. Publishing is opt-in through the workflow's `publish` input on that tag and requires an npm trusted publisher configured for `ci.yml`. Prereleases go to the `next` dist-tag. [npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/)

Originally forked from `@ronomon/utimes` with cross-platform improvements by Jule-. [Original package](https://www.npmjs.com/package/@ronomon/utimes) · [Jule-](https://github.com/Jule-)
