# Direct document conversion pilot (unpublished backend prototype)

This source is deliberately outside the static site's public/ folder. It is not a running upload form. No real files were used in its tests.

## Workflow
One PDF/JPEG/PNG batch, no customer account. The converter returns one editable Word file and one searchable PDF for each document. Use a random per-job receipt to authorize polling and downloads. Never publish uploads or results. On success remove originals atomically with the ready transition and expire outputs 24 hours after conversion. Failed or interrupted jobs expire as well. Apply the server-side upload limits even if the browser validation is bypassed.

## What is here
- `pilot.mjs`: job lifecycle; input allowlist and bounds; receipt authorization; output expiry and purge.
- `disk-store.mjs`: single-instance private-volume adapter; Node 20+.
- `pilot.test.mjs`: isolated synthetic lifecycle tests. Run `node document-pilot/pilot.test.mjs` from the repository root. The fixture renderer verifies workflow only; it does not produce real documents.

## Publish gate
Set up a separate conversion backend with a dedicated encrypted private data volume (no backups of job files), an isolated OCR and document-rendering process, and a periodic cleanup job. The renderer must preserve source text, detect page order, preserve tables where applicable, mark uncertainty, and return genuine editable DOCX and searchable PDF. Implement global/per-client upload throttling, concurrency and worker timeouts; validate decoded file/page/pixel counts in the sandbox. Do not open guest uploads until those controls work.

Wire the public form to that backend over HTTPS, with an exact allowed browser origin. Keep the receipt out of URLs and logs; accept it only from the customer's browser in an authorization header, store only its digest, and mark status and downloads private/no-store. Do not log file contents or filenames. Require attachment disposition for generated files. Test on mobile using one fictional typed PDF and one fictional handwritten sample, verify the Word and PDF results, check anonymous users cannot read each other's jobs, and prove expired files are removed from storage. Do not point the live form at a mock renderer. No payment, Google login, or account required for customers.
