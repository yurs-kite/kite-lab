# Running the isolated receiver

This local integration runner is for synthetic files, not a public release. The optional renderer covers selectable PDF text and **English printed scans only**. It does not prove handwriting, correct page reordering across files, editable table reconstruction, or the full multi-style conversion product.

- Use Node 20+, Python 3 with Pillow and python-docx, Poppler, Tesseract English data, DejaVu fonts, and LibreOffice Writer. Verify versions in a reproducible image.
- Run the renderer in an unprivileged resource-limited container with no outbound network, no credentials, no mounted site workspace, individual time limits and a private writable job directory. Set KITE_RENDERER to the executable absolute renderer path. Use a dedicated 0700 private storage directory with no snapshots of customer data.
- Start server.mjs with KITE_BROWSER_ORIGIN set to the exact test front-end origin and KITE_PRIVATE_DIR set to the private directory. It binds to loopback by default. Do not expose it publicly without approved HTTPS hosting, per-client rate limits, a stronger worker sandbox and review of orphan file cleanup after abrupt termination.
- GET /health reports whether the renderer executable is present, not whether OCR was independently validated. POST /receive returns a private receipt only once the whole batch is accepted. GET /job/{id} polls status using the receipt in its Authorization header. GET /job/{id}/docx or /pdf returns the attachment when ready. Do not put keys in URLs.
- Use a synthetic image and PDF, assert extracted text in Word and PDF, check cross-job denials and expiry, test on an Android browser, then review retention and worker behavior before enabling customer uploads. Do not route input to the old Cloudflare queue.
