// Applies the saved theme before first paint, to avoid a flash of the wrong
// theme. Kept as its own external file (rather than an inline <script> in
// index.html) so the page can run under a strict CSP (script-src 'self')
// without needing 'unsafe-inline' or a per-request nonce.
document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark';
