# Contributor guide

## Commands

Use Node.js 22 and install dependencies with `npm ci`.

- `npm run dev`: Astro development server.
- `npm run build`: static production build in `dist/`.
- `npm run preview`: preview the static build.
- `npm test`: unit tests for page ranges, sheet layout, codes and labels.
- `npm run receiver`: local receiver; build the frontend first.

No linter is configured. Run the tests and the production build for changes, then verify the affected flow. Receiver printing requires Windows and optional SumatraPDF; see README.md for setup.

## Architecture

Cloud Printing uses Astro, Preact components, TypeScript, XState, and Trystero's Nostr relay strategy for WebRTC pairing. The static website runs on an HTTPS host. The optional receiver serves the built website and local API on the laptop's loopback interface.

Key files:

- `src/pages/index.astro`: application entry and page structure.
- `src/components/SendSection.tsx`: file list, print settings, live preview, and sending.
- `src/components/PdfPreview.tsx`: PDF.js preview and page navigation.
- `src/components/TopBar.tsx`: header, connection state and the switch between sending and the print desk.
- `src/components/PrintDesk.tsx`: the shop's queue: the next job as a ticket, the rest in a table.
- `src/scripts/jobs.ts`: printing a received job, by print dialog or local receiver.
- `src/scripts/pages.ts`: page ranges and sheet layout, free of browser APIs so it can be tested.
- `src/scripts/printLayout.ts`: combine PDFs and photos into the final PDF, with greyscale and PDF print preferences.
- `src/scripts/machine.ts`: application state machine and event types.
- `src/scripts/actor.ts`: room actors, transfers, receipts, and receiver integration.
- `src/scripts/network.ts`: faster connection setup and the file data channel. Falls back to Trystero's own transfer with older versions.
- `src/scripts/codes.ts`: shop and customer codes, and the sheet label. Free of browser APIs so it can be tested.
- `src/scripts/identity.ts`: the shop's key, its proof to customers, customer codes, and backup.
- `src/components/QrScanner.tsx`: the in-app scanner, loaded only when needed.
- `server/print-receiver.mjs`: local PDF saving, Windows printer discovery, and optional unattended printing.
- `public/sw.js`: service worker caching.

## File flow

1. The shop's laptop creates a key once and stores it in the browser. The shop id is a hash of that key; its first six characters are the typed code and the QR link carries all twenty.
2. The customer joins the room for that code. The shop signs both DTLS fingerprints, and the phone checks the signature against the code before sending anything.
3. The shop gives the phone a customer code, stored against a per-shop hash so a returning phone gets the same one.
4. The customer adds PDFs and images and chooses print settings. The prepared PDF is stamped with `SHOP/CUSTOMER` and the sheet number, and updates on every change.
5. The phone sends the PDF with a job ID and metadata. The shop uses its own record of the customer code, never one from the metadata.
6. The job waits in the shop's queue. Print opens the print dialog, or posts to the local receiver when a printer is selected there.
7. A receipt identifies the job and reports the result to the phone.

The room is joined again after a network drop, because Trystero reopens relay sockets without resubscribing. Only one tab per browser answers for a shop. Never change how shop ids are derived: printed posters depend on it.

Only a preview that matches the current settings can be sent. Prepared PDFs are limited to 25 MB. Browser-only receiving validates the size and PDF signature; the local receiver applies its own checks. Do not assume browser receipt means physical printing succeeded.

Keep the local receiver bound to loopback. Use a small sample PDF without personal information when verifying transfer and printing.
