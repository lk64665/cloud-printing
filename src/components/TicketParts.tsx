/** Small drawings shared by the customer's ticket and the shop's print desk. */

export const RegistrationMark = () => (
  <svg class="reg-mark" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
    <circle cx="12" cy="12" r="6" /><path d="M12 1v22M1 12h22" />
  </svg>
)

export const UploadIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 16V4" /><path d="M6 10l6-6 6 6" /><path d="M4 20h16" />
  </svg>
)

export const PrinterIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" />
  </svg>
)

/** Shows where the code is printed on a page. */
export const StampedPage = () => (
  <svg class="stamped-page" width="42" height="54" viewBox="0 0 56 72" aria-hidden="true">
    <rect x="0.5" y="0.5" width="55" height="71" rx="2" fill="#fff" stroke="#cfcbc0" />
    <rect x="5" y="5" width="24" height="4" fill="#e4007c" />
    {[18, 26, 34, 42, 50].map((y, index) => <rect key={y} x="8" y={y} width={[40, 34, 40, 28, 38][index]} height="3" fill="#e0dcd1" />)}
  </svg>
)
