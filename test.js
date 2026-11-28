"use strict";

const assert = require("node:assert");
const crypto = require("node:crypto");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { inspect, generateV4, generateV7, formatUuid, parseCliArgs } = require("./uuidv.js");
const pkg = require("./package.json");

const CLI_PATH = path.join(__dirname, "uuidv.js");

function runCli(args, options = {}) {
	const env = { ...process.env };
	delete env.FORCE_COLOR;
	if (options.env) {
		Object.assign(env, options.env);
	}
	return spawnSync(process.execPath, [CLI_PATH, ...args], {
		input: options.input,
		encoding: "utf8",
		env,
	});
}

function test(name, fn) {
	try {
		fn();
		console.log(`  ok - ${name}`);
	} catch (err) {
		console.error(`  FAIL - ${name}`);
		throw err;
	}
}

function main() {
	console.log("Running uuidv test suite...");

	test("generateV4 produces RFC 9562 v4 layout and unique IDs", () => {
		const seen = new Set();
		for (let i = 0; i < 50; i++) {
			const id = generateV4();
			assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
			const info = inspect(id);
			assert.strictEqual(info.valid, true);
			assert.strictEqual(info.version, 4);
			assert.strictEqual(info.variant, "RFC 4122");
			assert.strictEqual(info.variantBits, "10");
			assert.strictEqual(info.bytes[6] >> 4, 0x4);
			assert.strictEqual(info.bytes[8] >> 6, 0b10);
			seen.add(id);
		}
		assert.strictEqual(seen.size, 50);
	});

	test("generateV7 produces RFC 9562 v7 bit layout and encodes current UTC ms timestamp", () => {
		const before = Date.now();
		const id = generateV7();
		const after = Date.now();

		assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		const info = inspect(id);
		assert.strictEqual(info.valid, true);
		assert.strictEqual(info.version, 7);
		assert.strictEqual(info.versionName, "Unix Epoch Time-Ordered");
		assert.strictEqual(info.variant, "RFC 4122");
		assert.strictEqual(info.variantBits, "10");
		assert.strictEqual(info.bytes[6] >> 4, 0x7);
		assert.strictEqual(info.bytes[8] >> 6, 0b10);
		assert.ok(info.timestampMs >= before && info.timestampMs <= after + 10);
		assert.strictEqual(info.timestamp, new Date(info.timestampMs).toISOString());
	});

	test("generateV7 supports explicit 48-bit timestamps and validates range", () => {
		const samples = [0, 1700000000123, 0xffffffffffff];
		for (const ts of samples) {
			const id = generateV7({ timestamp: ts });
			const info = inspect(id);
			assert.strictEqual(info.valid, true);
			assert.strictEqual(info.version, 7);
			assert.strictEqual(info.timestampMs, ts);
			assert.strictEqual(info.timestamp, new Date(ts).toISOString());
		}

		assert.throws(() => generateV7({ timestamp: -1 }), RangeError);
		assert.throws(() => generateV7({ timestamp: 1.5 }), RangeError);
		assert.throws(() => generateV7({ timestamp: 0x1000000000000 }), RangeError);
	});

	test("generateV7 preserves strict monotonic ordering across >4096 rapid calls", () => {
		const batch = [];
		for (let i = 0; i < 5000; i++) {
			batch.push(generateV7());
		}
		for (let i = 1; i < batch.length; i++) {
			assert.ok(
				batch[i - 1] < batch[i],
				`Expected strict order at index ${i}: ${batch[i - 1]} < ${batch[i]}`
			);
		}
	});

	test("inspect decodes formats, variants, Nil/Max, and rejects invalid strings", () => {
		const real = crypto.randomUUID();
		const upperInfo = inspect(real.toUpperCase());
		assert.strictEqual(upperInfo.valid, true);
		assert.strictEqual(upperInfo.uuid, real);
		assert.strictEqual(upperInfo.format, "standard");

		const compactInfo = inspect(real.replace(/-/g, ""));
		assert.strictEqual(compactInfo.valid, true);
		assert.strictEqual(compactInfo.format, "compact");
		assert.strictEqual(compactInfo.uuid, real);

		const urnInfo = inspect(`URN:UUID:${real.toUpperCase()}`);
		assert.strictEqual(urnInfo.valid, true);
		assert.strictEqual(urnInfo.format, "urn");
		assert.strictEqual(urnInfo.urn, `urn:uuid:${real}`);

		const v1 = inspect("550e8400-e29b-11d4-a716-446655440000");
		assert.strictEqual(v1.valid, true);
		assert.strictEqual(v1.version, 1);
		assert.strictEqual(v1.timestamp, undefined);

		const nilInfo = inspect("00000000-0000-0000-0000-000000000000");
		assert.strictEqual(nilInfo.valid, true);
		assert.strictEqual(nilInfo.versionName, "Nil UUID");
		assert.strictEqual(nilInfo.variantBits, "0");

		const maxInfo = inspect("ffffffff-ffff-ffff-ffff-ffffffffffff");
		assert.strictEqual(maxInfo.valid, true);
		assert.strictEqual(maxInfo.versionName, "Max UUID");
		assert.strictEqual(maxInfo.variantBits, "111");

		const msftInfo = inspect("550e8400-e29b-11d4-c716-446655440000");
		assert.strictEqual(msftInfo.valid, true);
		assert.strictEqual(msftInfo.variantBits, "110");

		assert.strictEqual(inspect("not-a-uuid").valid, false);
		assert.strictEqual(inspect("").valid, false);
		assert.strictEqual(inspect(null).valid, false);
		assert.strictEqual(inspect("12345678-1234-1234-1234-12345678901").valid, false);
		assert.strictEqual(inspect("urn:uuid:01936b3c7c0070008000000000000000").valid, false);
	});

	test("formatUuid applies upper, no-hyphens, and urn flags", () => {
		const sample = "01936b3c-7c00-7000-8000-1234567890ab";
		assert.strictEqual(formatUuid(sample), sample);
		assert.strictEqual(formatUuid(sample, { upper: true }), sample.toUpperCase());
		assert.strictEqual(
			formatUuid(sample, { hyphens: false }),
			"01936b3c7c00700080001234567890ab"
		);
		assert.strictEqual(formatUuid(sample, { urn: true }), `urn:uuid:${sample}`);
		assert.strictEqual(
			formatUuid(sample, { upper: true, hyphens: false, urn: true }),
			"urn:uuid:01936B3C7C00700080001234567890AB"
		);
	});

	test("CLI executable shebang works directly and --help / --version succeed", () => {
		const direct = spawnSync(CLI_PATH, ["--version"], { encoding: "utf8" });
		assert.strictEqual(direct.status, 0);
		assert.strictEqual(direct.stdout.trim(), `uuidv ${pkg.version}`);

		const help = runCli(["--help"]);
		assert.strictEqual(help.status, 0);
		assert.ok(help.stdout.includes("--v7"));
		assert.ok(help.stdout.includes("--inspect"));
		assert.ok(help.stdout.includes("--validate"));
	});

	test("CLI generation supports --v7, -n/--count, formatting flags, and --json", () => {
		const res = runCli(["--v7", "-n", "4", "--upper", "--no-hyphens", "--urn", "--json"]);
		assert.strictEqual(res.status, 0);
		const arr = JSON.parse(res.stdout);
		assert.strictEqual(arr.length, 4);
		for (const item of arr) {
			assert.match(item, /^urn:uuid:[0-9A-F]{32}$/);
			const raw = item.slice(9);
			const info = inspect(raw);
			assert.strictEqual(info.valid, true);
			assert.strictEqual(info.version, 7);
		}
		for (let i = 1; i < arr.length; i++) {
			assert.ok(arr[i - 1] < arr[i]);
		}

		const plain = runCli(["--count=3"]);
		assert.strictEqual(plain.status, 0);
		const lines = plain.stdout.trim().split("\n");
		assert.strictEqual(lines.length, 3);
		for (const ln of lines) {
			assert.strictEqual(inspect(ln).version, 4);
		}
	});

	test("CLI --inspect decodes UUIDv7 timestamp, bytes, JSON, and NO_COLOR", () => {
		const sample = generateV7({ timestamp: 1732792960123 });
		const res = runCli(["--inspect", sample], { env: { NO_COLOR: "1" } });
		assert.strictEqual(res.status, 0);
		assert.ok(!res.stdout.includes("\x1b["));
		assert.ok(res.stdout.includes(sample));
		assert.ok(res.stdout.includes("2024-11-28T11:22:40.123Z"));
		assert.ok(res.stdout.includes("1732792960123 ms"));
		assert.ok(res.stdout.includes("Unix Epoch Time-Ordered"));

		const jsonRes = runCli(["--inspect", sample, "--json"]);
		assert.strictEqual(jsonRes.status, 0);
		const parsed = JSON.parse(jsonRes.stdout);
		assert.strictEqual(parsed.valid, true);
		assert.strictEqual(parsed.version, 7);
		assert.strictEqual(parsed.timestampMs, 1732792960123);
		assert.strictEqual(parsed.timestamp, "2024-11-28T11:22:40.123Z");
		assert.strictEqual(parsed.hexBytes.length, 16);

		const badRes = runCli(["--inspect", "bad-uuid", "--no-color"]);
		assert.strictEqual(badRes.status, 1);
		assert.ok(badRes.stdout.includes("invalid"));
	});

	test("CLI --validate and stdin batching report exit status accurately", () => {
		const v4 = generateV4();
		const v7 = generateV7();

		const okArgs = runCli(["--validate", v4, v7]);
		assert.strictEqual(okArgs.status, 0);
		assert.ok(okArgs.stdout.includes("v4"));
		assert.ok(okArgs.stdout.includes("v7"));

		const badArgs = runCli(["--validate", v4, "not-a-uuid"]);
		assert.strictEqual(badArgs.status, 1);
		assert.ok(badArgs.stdout.includes("invalid"));

		const stdinOk = runCli(["--validate"], { input: `${v4}\n\n${v7}\n` });
		assert.strictEqual(stdinOk.status, 0);

		const stdinBad = runCli(["validate", "--stdin", "--json"], {
			input: `${v4}\nbad-id\n${v7}\n`,
		});
		assert.strictEqual(stdinBad.status, 1);
		const report = JSON.parse(stdinBad.stdout);
		assert.strictEqual(report.valid, false);
		assert.strictEqual(report.total, 3);
		assert.strictEqual(report.validCount, 2);
		assert.strictEqual(report.invalidCount, 1);
		assert.strictEqual(report.results[1].valid, false);
	});

	test("CLI rejects invalid flags and conflicting options", () => {
		assert.strictEqual(runCli(["--v4", "--v7"]).status, 1);
		assert.strictEqual(runCli(["--inspect", generateV4(), "--validate"]).status, 1);
		assert.strictEqual(runCli(["-n", "0"]).status, 1);
		assert.strictEqual(runCli(["--unknown-flag"]).status, 1);
		assert.strictEqual(runCli(["unexpected-arg"]).status, 1);
		assert.strictEqual(runCli(["--validate"], { input: "   \n" }).status, 1);
		assert.throws(() => parseCliArgs(["--count", "abc"]));
	});

	console.log("All tests passed!");
}

main();
