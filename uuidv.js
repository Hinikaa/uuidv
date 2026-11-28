#!/usr/bin/env node
// Zero-dependency RFC 9562 UUIDv4 & UUIDv7 generator, inspector, and validator.
"use strict";

const crypto = require("node:crypto");
const { version: PKG_VERSION } = require("./package.json");

const UUID_HYPHENATED_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i;
const UUID_COMPACT_RE = /^[0-9a-f]{32}$/i;
const URN_PREFIX_RE = /^urn:uuid:/i;

const VERSION_NAMES = {
	0: "Nil",
	1: "Gregorian Time-based",
	2: "DCE Security",
	3: "MD5 Name-based",
	4: "Random",
	5: "SHA-1 Name-based",
	6: "Reordered Gregorian Time-based",
	7: "Unix Epoch Time-Ordered",
	8: "Custom",
	15: "Max",
};

let lastV7Timestamp = -1;
let lastV7Seq = 0;

function bytesToCanonical(bytes) {
	const hex = Buffer.from(bytes).toString("hex");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Generate an RFC 9562 / RFC 4122 UUIDv4 string.
 * @returns {string}
 */
function generateV4() {
	return crypto.randomUUID();
}

/**
 * Generate an RFC 9562 UUIDv7 string with 48-bit Unix epoch ms timestamp and
 * 12-bit monotonic counter (RFC 9562 Section 6.2 Method 1) to preserve strict
 * lexicographical ordering within the same millisecond.
 * @param {{ timestamp?: number }} [options]
 * @returns {string}
 */
function generateV7(options = {}) {
	const bytes = crypto.randomBytes(16);
	let ts;
	let seq;

	if (options.timestamp !== undefined) {
		ts = Number(options.timestamp);
		if (!Number.isInteger(ts) || ts < 0 || ts > 0xffffffffffff) {
			throw new RangeError("UUIDv7 timestamp must be a 48-bit non-negative integer (0..281474976710655)");
		}
		seq = ((bytes[6] & 0x0f) << 8) | bytes[7];
	} else {
		const now = Date.now();
		if (now > lastV7Timestamp) {
			lastV7Timestamp = now;
			// Start with 11 random bits (high bit 0) to allow >= 2048 monotonic ticks per ms.
			lastV7Seq = ((bytes[6] & 0x07) << 8) | bytes[7];
		} else {
			lastV7Seq += 1;
			if (lastV7Seq > 0x0fff) {
				lastV7Timestamp += 1;
				lastV7Seq = 0;
			}
		}
		ts = lastV7Timestamp;
		seq = lastV7Seq;
	}

	const bigTs = BigInt(ts);
	bytes[0] = Number((bigTs >> 40n) & 0xffn);
	bytes[1] = Number((bigTs >> 32n) & 0xffn);
	bytes[2] = Number((bigTs >> 24n) & 0xffn);
	bytes[3] = Number((bigTs >> 16n) & 0xffn);
	bytes[4] = Number((bigTs >> 8n) & 0xffn);
	bytes[5] = Number(bigTs & 0xffn);

	// Version 7 (0111) + 12-bit rand_a / monotonic sequence
	bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
	bytes[7] = seq & 0xff;

	// Variant 10xx (RFC 4122 / RFC 9562)
	bytes[8] = (bytes[8] & 0x3f) | 0x80;

	return bytesToCanonical(bytes);
}

/**
 * Format a canonical UUID string according to formatting flags.
 * @param {string} uuid
 * @param {{ upper?: boolean, hyphens?: boolean, urn?: boolean }} [options]
 * @returns {string}
 */
function formatUuid(uuid, options = {}) {
	const { upper = false, hyphens = true, urn = false } = options;
	let body = hyphens ? uuid : uuid.replace(/-/g, "");
	body = upper ? body.toUpperCase() : body.toLowerCase();
	return urn ? `urn:uuid:${body}` : body;
}

/**
 * Parse and inspect a UUID string (canonical 8-4-4-4-12, URN, or 32-hex).
 * @param {string} input
 * @returns {object}
 */
function inspect(input) {
	if (typeof input !== "string") {
		return { valid: false };
	}
	const trimmed = input.trim();
	if (!trimmed) {
		return { valid: false };
	}

	let inputFormat = "standard";
	let body = trimmed;
	if (URN_PREFIX_RE.test(body)) {
		inputFormat = "urn";
		body = body.slice(9);
	}

	let hex;
	const hyphenMatch = UUID_HYPHENATED_RE.exec(body);
	if (hyphenMatch) {
		hex = (hyphenMatch[1] + hyphenMatch[2] + hyphenMatch[3] + hyphenMatch[4] + hyphenMatch[5]).toLowerCase();
	} else if (inputFormat === "standard" && UUID_COMPACT_RE.test(body)) {
		inputFormat = "compact";
		hex = body.toLowerCase();
	} else {
		return { valid: false };
	}

	const bytes = [];
	const hexBytes = [];
	for (let i = 0; i < 32; i += 2) {
		const pair = hex.slice(i, i + 2);
		hexBytes.push(pair);
		bytes.push(parseInt(pair, 16));
	}

	const canonical = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
	const version = (bytes[6] >> 4) & 0x0f;
	const variantNibble = (bytes[8] >> 4) & 0x0f;
	const isRfcVariant = variantNibble >= 8 && variantNibble <= 11;

	let variantDescription;
	let variantBits;
	if (isRfcVariant) {
		variantDescription = "RFC 4122 / RFC 9562";
		variantBits = "10";
	} else if (variantNibble < 8) {
		variantDescription = "NCS backward compatibility";
		variantBits = "0";
	} else if (variantNibble <= 13) {
		variantDescription = "Microsoft COM/DCOM";
		variantBits = "110";
	} else {
		variantDescription = "Reserved / Max";
		variantBits = "111";
	}

	const isNil = hex === "00000000000000000000000000000000";
	const isMax = hex === "ffffffffffffffffffffffffffffffff";
	const versionName = isNil
		? "Nil UUID"
		: isMax
			? "Max UUID"
			: VERSION_NAMES[version] || "Unknown";

	const result = {
		valid: true,
		uuid: canonical,
		urn: `urn:uuid:${canonical}`,
		format: inputFormat,
		version,
		versionName,
		variant: isRfcVariant ? "RFC 4122" : "other/legacy",
		variantDescription,
		variantBits,
		hex,
		bytes,
		hexBytes,
	};

	if (version === 7 && isRfcVariant) {
		const timestampMs = parseInt(hex.slice(0, 12), 16);
		result.timestampMs = timestampMs;
		result.timestamp = new Date(timestampMs).toISOString();
		result.randA = ((bytes[6] & 0x0f) << 8) | bytes[7];
	}

	return result;
}

function readStdin() {
	return new Promise((resolve) => {
		let data = "";
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", (chunk) => {
			data += chunk;
		});
		process.stdin.on("end", () => resolve(data));
	});
}

function shouldUseColor(noColorFlag) {
	if (noColorFlag) return false;
	if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "") return false;
	if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== "0") return true;
	return Boolean(process.stdout.isTTY);
}

function makeStylist(useColor) {
	const wrap = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : String(text));
	return {
		cyan: wrap("36"),
		boldCyan: wrap("1;36"),
		green: wrap("32"),
		red: wrap("31"),
		yellow: wrap("33"),
		dim: wrap("2"),
		bold: wrap("1"),
	};
}

function printHelp() {
	const helpText = `uuidv v${PKG_VERSION} — RFC 9562 UUIDv4 & UUIDv7 generator, inspector, and validator

Usage:
  uuidv [options]                      Generate one UUIDv4 (default) or UUIDv7 (--v7)
  uuidv --inspect <uuid>               Inspect version, variant, hex bytes, and v7 timestamp
  uuidv --validate [<uuid...>]         Validate UUIDs from args or stdin (non-zero on invalid)
  uuidv validate [<uuid...>] [--stdin] Backward-compatible validate subcommand

Options:
  --v4                  Generate UUIDv4 (random, default)
  --v7                  Generate UUIDv7 (RFC 9562 Unix-epoch time-ordered)
  -n, --count <N>       Generate N UUIDs (default: 1)
  --inspect <UUID>      Parse and decode a UUID string
  --validate            Validate positional UUIDs or stdin lines
  --stdin               Read UUIDs from stdin (used with validate/--validate)
  --upper               Uppercase hex output
  --no-hyphens          Omit hyphens (32 hex chars)
  --urn                 Format as urn:uuid:...
  --json                Output machine-readable JSON
  --no-color            Disable ANSI colors (also honors NO_COLOR)
  -h, --help            Show this help message
  -v, --version         Show version number`;
	console.log(helpText);
}

function parseCliArgs(argv) {
	const opts = {
		mode: "generate",
		versionFlag: null,
		count: 1,
		hasCount: false,
		inspectTarget: null,
		stdinFlag: false,
		upper: false,
		hyphens: true,
		urn: false,
		json: false,
		noColor: false,
		help: false,
		showVersion: false,
		positional: [],
	};

	let i = 0;
	if (argv[0] === "validate") {
		opts.mode = "validate";
		i = 1;
	} else if (argv[0] === "inspect") {
		opts.mode = "inspect";
		i = 1;
	}

	while (i < argv.length) {
		const arg = argv[i];
		if (arg === "-h" || arg === "--help") {
			opts.help = true;
		} else if (arg === "-v" || arg === "-V" || arg === "--version") {
			opts.showVersion = true;
		} else if (arg === "--v4") {
			if (opts.versionFlag === 7) throw new Error("cannot combine --v4 and --v7");
			opts.versionFlag = 4;
		} else if (arg === "--v7") {
			if (opts.versionFlag === 4) throw new Error("cannot combine --v4 and --v7");
			opts.versionFlag = 7;
		} else if (arg === "-n" || arg === "--count") {
			const val = argv[++i];
			if (val === undefined) throw new Error(`missing value for ${arg}`);
			const parsed = Number(val);
			if (!Number.isInteger(parsed) || parsed < 1) {
				throw new Error(`${arg} must be a positive integer`);
			}
			opts.count = parsed;
			opts.hasCount = true;
		} else if (arg.startsWith("--count=") || arg.startsWith("-n=")) {
			const val = arg.split("=")[1];
			const parsed = Number(val);
			if (!Number.isInteger(parsed) || parsed < 1) {
				throw new Error(`count must be a positive integer`);
			}
			opts.count = parsed;
			opts.hasCount = true;
		} else if (arg === "--inspect") {
			if (opts.mode === "validate") throw new Error("cannot combine --inspect and --validate");
			const val = argv[++i];
			if (val === undefined) throw new Error("missing UUID for --inspect");
			opts.mode = "inspect";
			opts.inspectTarget = val;
		} else if (arg.startsWith("--inspect=")) {
			if (opts.mode === "validate") throw new Error("cannot combine --inspect and --validate");
			const val = arg.slice("--inspect=".length);
			if (!val) throw new Error("missing UUID for --inspect");
			opts.mode = "inspect";
			opts.inspectTarget = val;
		} else if (arg === "--validate") {
			if (opts.mode === "inspect") throw new Error("cannot combine --inspect and --validate");
			opts.mode = "validate";
		} else if (arg === "--stdin") {
			opts.stdinFlag = true;
		} else if (arg === "--upper") {
			opts.upper = true;
		} else if (arg === "--no-hyphens") {
			opts.hyphens = false;
		} else if (arg === "--urn") {
			opts.urn = true;
		} else if (arg === "--json") {
			opts.json = true;
		} else if (arg === "--no-color") {
			opts.noColor = true;
		} else if (arg.startsWith("-")) {
			throw new Error(`unknown option: ${arg}`);
		} else {
			opts.positional.push(arg);
		}
		i += 1;
	}

	if (opts.mode === "inspect" && !opts.inspectTarget && opts.positional.length > 0) {
		opts.inspectTarget = opts.positional.shift();
	}

	return opts;
}

function renderInspectText(info, rawInput, style) {
	if (!info.valid) {
		return `${style.red("invalid")}  ${rawInput}`;
	}
	const lines = [
		`${style.dim("UUID     ")}  ${style.boldCyan(info.uuid)}`,
		`${style.dim("URN      ")}  ${info.urn}`,
		`${style.dim("Version  ")}  ${style.bold(String(info.version))} ${style.dim(`(${info.versionName}, RFC 9562)`)}`,
		`${style.dim("Variant  ")}  ${style.green(info.variantDescription)} ${style.dim(`(bits: ${info.variantBits})`)}`,
	];
	if (info.timestamp !== undefined) {
		lines.push(
			`${style.dim("Timestamp")}  ${style.cyan(info.timestamp)} ${style.dim(`(${info.timestampMs} ms)`)}`
		);
		lines.push(
			`${style.dim("Rand A   ")}  0x${info.randA.toString(16).padStart(3, "0")} ${style.dim(`(${info.randA}, 12 bits)`)}`
		);
	}
	lines.push(`${style.dim("Bytes    ")}  ${style.dim(info.hexBytes.join(" "))}`);
	return lines.join("\n");
}

async function runValidate(opts, style) {
	const shouldReadStdin =
		opts.stdinFlag || (opts.positional.length === 0 && !process.stdin.isTTY);

	const lines = shouldReadStdin
		? (await readStdin())
				.split(/\r?\n/)
				.map((l) => l.trim())
				.filter(Boolean)
		: opts.positional;

	if (lines.length === 0) {
		console.error("usage: uuidv --validate <uuid...>  |  echo <uuids> | uuidv --validate");
		return 1;
	}

	let allValid = true;
	let validCount = 0;
	let invalidCount = 0;
	const jsonResults = [];

	for (const line of lines) {
		const result = inspect(line);
		if (result.valid) {
			validCount += 1;
			if (opts.json) {
				jsonResults.push({ input: line, ...result });
			} else {
				const status = style.green("valid");
				const ver = style.cyan(`v${result.version}`);
				console.log(`${line}  ${status}  ${ver}  ${result.variant}`);
			}
		} else {
			allValid = false;
			invalidCount += 1;
			if (opts.json) {
				jsonResults.push({ input: line, valid: false });
			} else {
				console.log(`${line}  ${style.red("invalid")}`);
			}
		}
	}

	if (opts.json) {
		console.log(
			JSON.stringify(
				{
					valid: allValid,
					total: lines.length,
					validCount,
					invalidCount,
					results: jsonResults,
				},
				null,
				2
			)
		);
	}

	return allValid ? 0 : 1;
}

async function main(argv) {
	let opts;
	try {
		opts = parseCliArgs(argv);
	} catch (err) {
		console.error(`error: ${err.message}`);
		return 1;
	}

	if (opts.help) {
		printHelp();
		return 0;
	}

	if (opts.showVersion) {
		console.log(`uuidv ${PKG_VERSION}`);
		return 0;
	}

	const style = makeStylist(shouldUseColor(opts.noColor));

	if (opts.mode === "inspect") {
		if (!opts.inspectTarget) {
			console.error("usage: uuidv --inspect <uuid>");
			return 1;
		}
		const info = inspect(opts.inspectTarget);
		if (opts.json) {
			console.log(JSON.stringify(info.valid ? info : { valid: false, input: opts.inspectTarget }, null, 2));
		} else {
			console.log(renderInspectText(info, opts.inspectTarget, style));
		}
		return info.valid ? 0 : 1;
	}

	if (opts.mode === "validate") {
		return runValidate(opts, style);
	}

	if (opts.positional.length > 0) {
		console.error(`error: unexpected argument: ${opts.positional[0]}`);
		return 1;
	}

	const useV7 = opts.versionFlag === 7;
	const out = [];
	for (let i = 0; i < opts.count; i++) {
		const raw = useV7 ? generateV7() : generateV4();
		out.push(formatUuid(raw, { upper: opts.upper, hyphens: opts.hyphens, urn: opts.urn }));
	}

	if (opts.json) {
		console.log(JSON.stringify(out, null, 2));
	} else {
		for (const id of out) {
			console.log(id);
		}
	}

	return 0;
}

if (require.main === module) {
	main(process.argv.slice(2)).then((code) => {
		process.exit(code);
	});
}

module.exports = {
	inspect,
	generateV4,
	generateV7,
	formatUuid,
	parseCliArgs,
};
