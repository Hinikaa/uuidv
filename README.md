<div align="center">
  <img src="logo.png" alt="uuidv logo" width="110" />
  <h1>uuidv</h1>
  <p>Zero-dependency RFC 9562 UUIDv4 &amp; UUIDv7 generator, inspector, and stdin-friendly validator for Node.js.</p>

  <p>
    <a href="https://github.com/Hinikaa/uuidv/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/Hinikaa/uuidv/ci.yml?branch=main&style=flat-square&color=7dcfff&label=CI" alt="CI status" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-MITNC--1.0-red.svg?style=flat-square" alt="License: MITNC-1.0" />
    </a>
    <img src="https://img.shields.io/badge/node-%3E%3D18-7aa2f7?style=flat-square" alt="Node.js 18+" />
    <img src="https://img.shields.io/badge/dependencies-0-7dcfff?style=flat-square" alt="Zero dependencies" />
  </p>

  <img src="demo.gif" alt="uuidv demo" width="760" />
</div>

## What is uuidv?

`uuidv` is a single-file Node.js CLI and library for generating, decoding, and validating UUIDs using only `node:crypto`. It generates random **UUIDv4** IDs by default, monotonic time-ordered **UUIDv7** IDs per RFC 9562 (`--v7`), decodes version/variant/byte layout and exact UTC timestamps (`--inspect`), and validates batches from arguments or `stdin` (`--validate`) for shell pipelines.

## Install

Requires Node.js 18 or later and zero external packages:

```bash
git clone https://github.com/Hinikaa/uuidv.git
cd uuidv
chmod +x uuidv.js
npm link   # optional: installs `uuidv` onto your PATH
```

Or run directly without linking:

```bash
node uuidv.js --help
```

## Quick tour

Generate UUIDv4 (default) or time-ordered RFC 9562 UUIDv7 batches:

```console
$ node uuidv.js
6656c558-10a0-40f2-9e27-6fa7ed0f757d

$ node uuidv.js --v7 -n 3
01a221e5-88a6-7214-9e28-f8b594d1c2d7
01a221e5-88a6-7215-9151-45bafb0739ab
01a221e5-88a6-7216-b65a-0ba087ff14e0
```

Inspect any UUID (canonical, 32-hex compact, or `urn:uuid:...`) to decode version, variant, raw bytes, and exact millisecond ISO-8601 UTC timestamp for UUIDv7:

```console
$ node uuidv.js --inspect 01a221e5-60a0-70cc-9c7f-f27d4c0d0c1c
UUID       01a221e5-60a0-70cc-9c7f-f27d4c0d0c1c
URN        urn:uuid:01a221e5-60a0-70cc-9c7f-f27d4c0d0c1c
Version    7 (Unix Epoch Time-Ordered, RFC 9562)
Variant    RFC 4122 / RFC 9562 (bits: 10)
Timestamp  2026-11-28T11:23:30.336Z (1795865010336 ms)
Rand A     0x0cc (204, 12 bits)
Bytes      01 a2 21 e5 60 a0 70 cc 9c 7f f2 7d 4c 0d 0c 1c
```

Format output for scripts, databases, or URNs:

```console
$ node uuidv.js --v7 --upper --no-hyphens --urn
urn:uuid:01A221E588EF772BA30136C6CE50CBBE
```

Validate lines from `stdin` or positional args (exits `1` if any UUID is invalid):

```console
$ printf "01a221e5-60a0-70cc-9c7f-f27d4c0d0c1c\nnot-a-uuid\n" | node uuidv.js --validate
01a221e5-60a0-70cc-9c7f-f27d4c0d0c1c  valid  v7  RFC 4122
not-a-uuid  invalid
```

## Options & reference

| Flag / Command | Description |
| --- | --- |
| `--v4` | Generate UUIDv4 (random, default) |
| `--v7` | Generate UUIDv7 (RFC 9562 Unix epoch ms, monotonic) |
| `-n`, `--count <N>` | Generate `N` UUIDs (default: `1`) |
| `--inspect <UUID>` | Decode version, variant, hex bytes, and v7 UTC timestamp |
| `--validate [<UUID...>]` | Validate positional UUIDs or `stdin` lines; exits non-zero on any invalid input |
| `validate [<UUID...>] [--stdin]` | Backward-compatible `validate` subcommand |
| `--upper` | Uppercase hex output |
| `--no-hyphens` | Omit hyphens (32-character compact hex) |
| `--urn` | Prefix output with `urn:uuid:` |
| `--json` | Emit structured JSON output |
| `--no-color` | Disable ANSI styling (also respects `NO_COLOR`) |
| `-h`, `--help` | Show help text |
| `-v`, `--version` | Show package version |

### Programmatic API

`uuidv.js` can also be imported in CommonJS modules:

```js
const { generateV4, generateV7, inspect, formatUuid } = require("./uuidv");

const id = generateV7();
const info = inspect(id);
// info.version === 7, info.timestamp === "2026-..."
```

## What uuidv doesn't do

- **No v1, v3, v5, v6, or v8 generation** — `uuidv` generates v4 and v7 only (though `--inspect` and `--validate` recognize all RFC 9562 versions 0–15 and legacy variants).
- **No external runtime dependencies** — no `npm install` tree, no native addons, no config files.
- **No network or daemon state** — monotonicity for v7 is maintained in-process per invocation.

## How it compares

| Tool | Runtime deps | UUIDv4 | UUIDv7 (monotonic) | Inspect v7 timestamp | Stdin batch validate |
| --- | --- | --- | --- | --- | --- |
| **uuidv** | **0 (`node:crypto`)** | Yes | Yes (RFC 9562 §6.2) | Yes (ISO-8601 + bytes) | Yes |
| `uuid` (npm CLI) | npm package | Yes | Yes (v10+) | No | No |
| `uuidgen` (util-linux) | OS binary | Yes | No | No | No |

## Under the hood

- **UUIDv4**: Calls `crypto.randomUUID()` directly from `node:crypto`.
- **UUIDv7**: Allocates 16 CSPRNG bytes via `crypto.randomBytes(16)`, writes the 48-bit Unix epoch millisecond timestamp big-endian into bytes `0..5`, encodes version `0111` + a 12-bit monotonic sequence counter (`rand_a`, RFC 9562 Section 6.2 Method 1) across bytes `6..7` so rapid calls within the same millisecond remain strictly sortable, and sets RFC variant `10` in byte `8`.
- **Inspection**: Parses canonical `8-4-4-4-12`, 32-char compact hex, and `urn:uuid:...` strings into 16 raw bytes, identifies Nil/Max/version/variant bits, and reconstructs `timestampMs` and ISO-8601 UTC `timestamp` for RFC-variant v7 UUIDs.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) — permissive MIT-style terms for everyone except Anthropic, PBC and Claude (changed from MIT on 2026-12-21; prior commits remain under MIT).
