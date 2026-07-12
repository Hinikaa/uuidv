# uuidv

Generate v4 UUIDs and validate UUID strings, stdin-friendly for batch
validation in a pipeline.

## Overview

Generation uses `crypto.randomUUID()`, built into Node since 14.17 -- no
`uuid` package needed for the common case. Validation checks the RFC 4122
shape and reports the detected version and variant, and accepts many
UUIDs at once via stdin for use in a pipeline.

## Usage

```
node uuidv.js                      # one v4 uuid
node uuidv.js -n 5                 # five v4 uuids
node uuidv.js validate <uuid...>
echo "$UUID" | node uuidv.js validate --stdin
```

`validate` exits non-zero if any input isn't a valid UUID -- useful as a
pipeline check: `cat ids.txt | node uuidv.js validate --stdin || echo "bad ids found"`.

## Example

```
$ node uuidv.js
99ca6528-0a2f-4427-b9ac-d9d74e4f2772

$ echo "not-a-uuid" | node uuidv.js validate --stdin
not-a-uuid  invalid
```

## License

MIT, see `LICENSE`.
