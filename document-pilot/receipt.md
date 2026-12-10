# Confirmed transfer

On the browser, use sendBatch(url, files, {report}) from receipt.mjs. Bind report to a live status element using textContent. Keep the upload button disabled during transfer, and retain the returned receipt only in the browser session; never put the secret in a URL. Show conversion status separately.

Set the public form's HTTPS URL only after deploying the receiver with a real conversion worker. Configure allowedOrigin to the exact production website origin. Provide isReady, an admission callback that enforces rate, concurrency, time and memory limits, and a receiveBatch callback that resolves only once the real converter accepts every file. The ingest request streams to the worker without R2, accumulating one bounded batch in memory for validation. The receiver does not log file data, cache file results or claim that conversion has completed.

Run node document-pilot/receipt.test.mjs with Node 20+ to exercise the receipt protocol. The test converter is a fixture, not OCR. Deployment still needs real converter, a private result delivery path and browser testing on the main domain. Do not serve this directory directly or enable the existing queue as a fallback.
