# Cloud Printing

Send PDFs and photos from a phone to a print shop's laptop. The customer scans the shop's poster, sets up the pages and sends. No login, no app, and the file isn't uploaded to a server.

**[Open the web app](https://cloud-printing-lb.vercel.app/)** on the shop's laptop, type the shop's name and print the poster.

![A phone connects to Sharma Prints and gets the code A001, adds a PDF and a photo, and sends them. The job appears on the shop's laptop under A001.](docs/images/demo.gif)

*Recorded with the real app in two browser windows on one computer, using a local relay for pairing. No physical printer involved.*

## Built on printer.party

This project started from [printer.party](https://github.com/bemayr/printer.party) by [Bernhard Mayr](https://github.com/bemayr), used under the ISC License. The pairing flow, the four-character codes, the core state machine and the first version of the interface are his work.

I added:

- **A permanent code for each shop:** it survives restarts and network cuts, prints as a poster, and can be backed up to a file.
- **A code for each customer:** a returning phone gets the same one. `SHOP/CUSTOMER` and the sheet number are printed small on the top left of every sheet, so mixed-up pages can be sorted.
- **Proof that it's the real shop:** a copied code can't collect customers' files.
- **Several files in one job:** combine PDFs and photos, reorder them, and print them as one document.
- **Page setup on the phone:** copies, greyscale, 1, 2 or 4 pages per sheet, orientation, paper size, margins, page ranges, print sides, and fit or fill for photos.
- **A live preview:** it updates as you change settings, and it's the same PDF the laptop gets.
- **A job queue on the laptop:** each job shows the customer's code, sheets and copies, with Print, Open, Download and Remove.
- **Receipts:** the phone is told what happened on the laptop, or that no confirmation arrived.
- **A Windows receiver:** a small local Node.js server that saves each PDF and can print it without anyone at the laptop.
- **A redesigned site and icon.** The white page on screen is the paper: it shows the pairing code when receiving and the real print preview when sending. Light and dark themes.

## How it works

```mermaid
sequenceDiagram
    participant P as Phone
    participant N as Public Nostr relays
    participant L as Laptop
    L->>N: Wait in a room named by the shop code
    P->>N: Join with the scanned or typed code
    N-->>P: Connection details
    N-->>L: Connection details
    Note over P: Page setup and preview, on the phone
    L->>P: Signed proof that it owns the code, and a customer code
    P->>L: Prepared PDF over WebRTC
    L->>P: Receipt
    Note over L: Press Print, or let the receiver save and print it
```

The relays only help the two devices find each other. The file goes over an encrypted WebRTC connection between them.

| Part | Built with |
| --- | --- |
| Interface | Astro, Preact, TypeScript |
| App states (pairing, sending, errors) | XState |
| Pairing and transfer | Trystero over Nostr relays, WebRTC |
| Page setup and preview | pdf-lib, PDF.js |
| Windows receiver | Node.js, SumatraPDF |

## Limits to know about

- **Anyone with the shop code can send files.** That's what a poster is for, so jobs wait for a click before printing. Automatic printing is off unless the shop turns it on.
- **The code lives in the browser.** Clearing its data loses it, so save a backup file. Keep that file private: it holds the shop's key.
- **Typed codes are weaker than scanned ones.** The QR code carries a long fingerprint of the shop's key. The six typed characters could be faked by someone with a lot of computing time. Without a central server, two shops could also share the same six characters, though that's very unlikely.
- **Private browsing gives a customer a new code each time.**
- **Some PDF pages become images:** greyscale, scanned and rotated pages, and pages with comments or form fields. Other pages keep their original sharp, selectable text.
- **25 MB maximum for the finished PDF**, and 100 MB for the files you pick. Password-protected PDFs don't work.
- **Strict networks can block pairing.** Some campus or guest Wi-Fi stops direct connections, and there is no fallback server for the file.
- **Automatic printing is Windows only.** Without the receiver, you press **Print** on the laptop and set the copies in the print dialog.
- **"Sent to the printer" isn't proof of paper.** It means the print job was handed over, not that pages came out.
- **Automated tests only cover page ranges and sheet layout** (`npm test`), plus codes and labels. Pairing and transfers are checked by hand.

## Print automatically on Windows

You need Node.js 22. In the project folder:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run receiver
```

If you set the receiver up before 31 December 2026, pull the latest code and build again. Older builds can't pair with the current site. The receiver's address has its own shop code, separate from the hosted site's. To use one code for both, save a backup on one and restore it on the other, then keep only one open.

Open http://127.0.0.1:4321 **on the laptop** and scan its QR code. Printed PDFs are saved to **Downloads / Cloud Printing**.

To print as well as save, install [SumatraPDF](https://www.sumatrapdfreader.org/download-free-pdf-viewer) and point the receiver to it:

```powershell
$env:SUMATRA_PDF_PATH = 'C:\Program Files\SumatraPDF\SumatraPDF.exe'
npm.cmd run receiver
```

Then choose one under **Printer** on the laptop page. Jobs print when you press Print, or as they arrive if you tick the box below it. Your choice lasts until the receiver restarts. If printing fails, the PDF is still saved. Double-sided printing depends on the printer and its driver.

<details>
<summary>Receiver settings</summary>

Set these as environment variables before starting the receiver.

| Variable | What it does | Default |
| --- | --- | --- |
| `SUMATRA_PDF_PATH` | Path to SumatraPDF | `SumatraPDF.exe` |
| `PRINT_PRINTER` | Printer selected at startup | None, save only |
| `PRINT_SAVE_DIR` | Folder for received PDFs | `Downloads/Cloud Printing` |
| `PRINT_PORT` | Local port | `4321` |
| `PRINT_SENDER_URL` | HTTPS site the QR code opens | The hosted web app |

The receiver only listens on the laptop itself (`127.0.0.1`), so other devices on the network can't reach it directly.

</details>

Something not working? See [troubleshooting](docs/troubleshooting.md).

## Work on the code

```sh
git clone https://github.com/lk64665/cloud-printing.git
cd cloud-printing
npm ci
npm run dev
```

On Windows PowerShell, use `npm.cmd` if `npm` is blocked. The receiver serves the built site, so run `npm run build` before `npm run receiver`. `npm run build` writes a static site to `dist/`, which any HTTPS static host can serve.

For a pull request, run `npm test` and the build, test the flow you changed with a sample PDF that has no personal information, and say what you checked. [CLAUDE.md](CLAUDE.md) maps out the source files.

## License

[ISC](LICENSE), copyright Bernhard Mayr for the original project.
