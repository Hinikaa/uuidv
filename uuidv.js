#!/usr/bin/env node
// Generate v4 UUIDs (crypto.randomUUID -- built into Node, no uuid
// package needed) and validate UUID strings, stdin-friendly for batch
// validation in a pipeline.
"use strict";

const crypto = require("crypto");

const UUID_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i;

function inspect(uuid) {
	const match = UUID_RE.exec(uuid.trim());
	if (!match) {
		return { valid: false };
	}
	const version = parseInt(match[3][0], 16);
	const variantNibble = parseInt(match[4][0], 16);
	// RFC 4122 variant: top bits of that nibble are 10xx (nibble 8-b)
	const variant = variantNibble >= 8 && variantNibble <= 11 ? "RFC 4122" : "other/legacy";
	return { valid: true, version, variant };
}

function readStdin() {
	return new Promise((resolve) => {
		let data = "";
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", (chunk) => (data += chunk));
		process.stdin.on("end", () => resolve(data));
	});
}

async function main(argv) {
	if (argv[0] === "validate") {
		const rest = argv.slice(1);
		const useStdin = rest.includes("--stdin");
		const lines = useStdin
			? (await readStdin()).split("\n").map((l) => l.trim()).filter(Boolean)
			: rest.filter((a) => a !== "--stdin");

		if (lines.length === 0) {
			console.error("usage: uuidv validate <uuid...>  |  echo <uuids> | uuidv validate --stdin");
			process.exit(1);
		}

		let allValid = true;
		for (const line of lines) {
			const result = inspect(line);
			if (result.valid) {
				console.log(`${line}  valid  v${result.version}  ${result.variant}`);
			} else {
				console.log(`${line}  invalid`);
				allValid = false;
			}
		}
		process.exit(allValid ? 0 : 1);
	}

	let count = 1;
	const nIndex = argv.indexOf("-n");
	if (nIndex !== -1) {
		count = parseInt(argv[nIndex + 1], 10);
	}
	for (let i = 0; i < count; i++) {
		console.log(crypto.randomUUID());
	}
}

if (require.main === module) {
	main(process.argv.slice(2));
}

module.exports = { inspect };
