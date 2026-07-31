// State Management
let state = {
  configured: false,
  authenticated: false,
  emailAddress: null,
  activeFolderId: null,
  activeFolderName: 'Inbox',
  activeMessageId: null,
  folders: [],
  messages: [],
  selectedEmailDetail: null,
  aliases: [],
  activeAlias: null
};

// DOM Elements
const loginScreen = document.getElementById('loginScreen');
const appScreen = document.getElementById('appScreen');

const authError = document.getElementById('authError');
const loginOauthOptions = document.getElementById('loginOauthOptions');
const loginDivider = document.getElementById('loginDivider');
const btnSignOutFromLogin = document.getElementById('btnSignOutFromLogin');

const setupForm = document.getElementById('setupForm');
const clientIdInput = document.getElementById('clientId');
const clientSecretInput = document.getElementById('clientSecret');
const regionSelect = document.getElementById('region');
const btnToggleAdvanced = document.getElementById('btnToggleAdvanced');
const advancedSetup = document.getElementById('advancedSetup');

const btnCompose = document.getElementById('btnCompose');
const folderList = document.getElementById('folderList');
const userName = document.getElementById('userName');
const userEmail = document.getElementById('userEmail');
const userAvatar = document.getElementById('userAvatar');
const btnDisconnect = document.getElementById('btnDisconnect');

const currentFolderName = document.getElementById('currentFolderName');
const searchInput = document.getElementById('searchInput');
const mailItemsContainer = document.getElementById('mailItemsContainer');

const detailPlaceholder = document.getElementById('detailPlaceholder');
const detailContainer = document.getElementById('detailContainer');
const detailSubject = document.getElementById('detailSubject');
const detailSenderAvatar = document.getElementById('detailSenderAvatar');
const detailSenderName = document.getElementById('detailSenderName');
const detailSenderEmail = document.getElementById('detailSenderEmail');
const detailDate = document.getElementById('detailDate');
const detailBody = document.getElementById('detailBody');
const detailBodyContainer = document.getElementById('detailBodyContainer');
const btnToggleEmailDark = document.getElementById('btnToggleEmailDark');

const btnStarMessage = document.getElementById('btnStarMessage');
const btnQuickReply = document.getElementById('btnQuickReply');
const btnDetailMore = document.getElementById('btnDetailMore');
const detailMoreMenu = document.getElementById('detailMoreMenu');
const btnMenuMarkUnreadLabel = document.getElementById('btnMenuMarkUnreadLabel');

const composeModal = document.getElementById('composeModal');
const composeForm = document.getElementById('composeForm');
const composeFrom = document.getElementById('composeFrom');
const composeTo = document.getElementById('composeTo');
const composeSubject = document.getElementById('composeSubject');
const composeContent = document.getElementById('composeContent');
const btnComposeClose = document.getElementById('btnComposeClose');

const btnUserProfile = document.getElementById('btnUserProfile');
const aliasPopover = document.getElementById('aliasPopover');
const aliasList = document.getElementById('aliasList');

const toastNotification = document.getElementById('toastNotification');
const toastMessage = document.getElementById('toastMessage');

// Initial setup on load
document.addEventListener('DOMContentLoaded', async () => {
  await applyBranding();
  init();
  initSettings();
  initAccentColor();
  initEmailDarkPreview();
});

// Branding (app name, logo, accent color) is configured server-side via env
// vars, so this same codebase can be a specifically-branded deployment or a
// neutral self-hosted instance without editing any code. accentColor is a
// *default* only - it never overrides a color the user has personally picked
// (see applyDefaultAccentForTheme below).
let brandAccentColor = null;

async function applyBranding() {
  try {
    const res = await fetch('/api/branding');
    const branding = await res.json();

    if (branding.appName) {
      document.getElementById('pageTitle').textContent = branding.appName;
    }
    if (branding.logoUrl) {
      document.getElementById('faviconLink').href = branding.logoUrl;
      document.getElementById('logoIcon').src = branding.logoUrl;
    }
    if (branding.accentColor) {
      brandAccentColor = branding.accentColor;
    }
  } catch (err) {
    console.error('Failed to load branding config:', err);
  }
}

// "Dark preview" for email bodies (see the .email-dark-mode CSS comment for how).
// Defaults to following the app's own theme, but the user can override per-session
// via the toggle button if a particular email renders oddly inverted.
function initEmailDarkPreview() {
  const stored = localStorage.getItem('emailDarkPreview');
  let enabled = stored !== null ? stored === 'true' : document.documentElement.dataset.theme === 'dark';

  function apply() {
    detailBodyContainer.classList.toggle('email-dark-mode', enabled);
    btnToggleEmailDark.classList.toggle('active', enabled);
  }

  apply();

  btnToggleEmailDark.addEventListener('click', () => {
    enabled = !enabled;
    localStorage.setItem('emailDarkPreview', String(enabled));
    apply();
  });
}

// Settings modal & theme selector
function initSettings() {
  const btnSettings = document.getElementById('btnSettings');
  const btnSettingsClose = document.getElementById('btnSettingsClose');
  const settingsModal = document.getElementById('settingsModal');
  const themeOptions = document.querySelectorAll('.theme-option');

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    themeOptions.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.themeValue === theme);
    });
    // Keep the default accent (white/black) following the theme, unless the
    // user has explicitly picked their own accent color.
    applyDefaultAccentForTheme();
  }

  applyTheme(localStorage.getItem('theme') || 'dark');

  themeOptions.forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeValue));
  });

  const signatureEditor = document.getElementById('signatureEditor');
  const btnSaveSignature = document.getElementById('btnSaveSignature');

  btnSettings.addEventListener('click', () => {
    settingsModal.style.display = 'flex';
    signatureEditor.innerHTML = state.signature || '';
  });

  btnSaveSignature.addEventListener('click', async () => {
    const signature = signatureEditor.innerHTML.trim();
    btnSaveSignature.disabled = true;
    try {
      const res = await fetch('/api/account/signature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature })
      });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);
      state.signature = signature;
      showToast('Signature saved.', 'success');
    } catch (err) {
      console.error('Failed to save signature:', err);
      showToast('Failed to save signature.', 'error');
    } finally {
      btnSaveSignature.disabled = false;
    }
  });

  btnSettingsClose.addEventListener('click', () => {
    settingsModal.style.display = 'none';
  });

  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      settingsModal.style.display = 'none';
    }
  });
}

// Accent color selector (jewel tone presets + custom picker). The default accent
// (when the user hasn't explicitly picked one) follows the app theme: white on
// dark, black on light - see applyDefaultAccentForTheme().
function contrastTextForAccent(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#14141a' : '#ffffff';
}

function applyAccentColor(hex, persist) {
  document.documentElement.style.setProperty('--accent-primary', hex);
  document.documentElement.style.setProperty('--accent-text', contrastTextForAccent(hex));
  if (persist) {
    localStorage.setItem('accentColor', hex);
  }

  document.querySelectorAll('.accent-swatch[data-accent]').forEach(s => {
    s.classList.toggle('active', s.dataset.accent.toLowerCase() === hex.toLowerCase());
  });
  const picker = document.getElementById('accentColorPicker');
  if (picker) picker.value = hex;
}

// Only takes effect if the user hasn't explicitly chosen their own accent color.
// A server-configured brand accent (BRAND_ACCENT_COLOR) wins over the plain
// theme default, but never over a color the user picked themselves.
function applyDefaultAccentForTheme() {
  if (localStorage.getItem('accentColor')) return;
  if (brandAccentColor) {
    applyAccentColor(brandAccentColor, false);
    return;
  }
  const theme = document.documentElement.dataset.theme;
  applyAccentColor(theme === 'light' ? '#000000' : '#ffffff', false);
}

function initAccentColor() {
  const swatches = document.querySelectorAll('.accent-swatch[data-accent]');
  const picker = document.getElementById('accentColorPicker');

  const saved = localStorage.getItem('accentColor');
  if (saved) {
    applyAccentColor(saved, true);
  } else {
    applyDefaultAccentForTheme();
  }

  swatches.forEach(s => {
    s.addEventListener('click', () => applyAccentColor(s.dataset.accent, true));
  });

  picker.addEventListener('input', (e) => applyAccentColor(e.target.value, true));
}

// Toast notification helper
function showToast(message, type = 'success') {
  toastMessage.textContent = message;
  toastNotification.className = `toast show toast-${type}`;
  
  setTimeout(() => {
    toastNotification.classList.remove('show');
  }, 4000);
}

// Format Unix Timestamp or ISO string
function formatDate(timestamp) {
  if (!timestamp) return '';
  const date = new Date(Number(timestamp) || timestamp);
  const now = new Date();
  
  // If today, return just the time
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  
  // If this year, return Month Day
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  
  // Otherwise return full date
  return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

// Generate text avatar prefix
function getAvatarText(name) {
  if (!name) return '?';
  return name.trim().charAt(0).toUpperCase();
}

// BIMI (Brand Indicators for Message Identification) logo lookup, cached per domain
const bimiLogoCache = {};
async function getBimiLogoUrl(domain) {
  if (!domain) return null;
  if (Object.prototype.hasOwnProperty.call(bimiLogoCache, domain)) {
    return bimiLogoCache[domain];
  }
  try {
    const res = await fetch(`/api/bimi?domain=${encodeURIComponent(domain)}`);
    const data = await res.json();
    bimiLogoCache[domain] = data.logoUrl || null;
  } catch (err) {
    bimiLogoCache[domain] = null;
  }
  return bimiLogoCache[domain];
}

// Swap an avatar element's initials for a sender's BIMI brand logo, if one resolves.
// `isStillRelevant` guards against a slow lookup overwriting the avatar after the
// user has already navigated to a different email.
function applyBimiAvatar(avatarEl, senderEmail, fallbackText, isStillRelevant) {
  const domain = (senderEmail.split('@')[1] || '').trim().toLowerCase();
  if (!domain) return;

  getBimiLogoUrl(domain).then(logoUrl => {
    if (!logoUrl || !avatarEl.isConnected) return;
    if (isStillRelevant && !isStillRelevant()) return;
    const img = document.createElement('img');
    img.className = 'bimi-logo';
    img.alt = '';
    img.onerror = () => { avatarEl.textContent = fallbackText; };
    img.src = logoUrl;
    avatarEl.innerHTML = '';
    avatarEl.appendChild(img);
  });
}

// Folder SVG Icon map
function getFolderIcon(folderName) {
  const name = folderName.toLowerCase();
  
  // Inline SVG strings for different folders
  if (name.includes('inbox')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path></svg>`;
  }
  if (name.includes('sent')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>`;
  }
  if (name.includes('draft')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>`;
  }
  if (name.includes('trash') || name.includes('deleted')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
  }
  if (name.includes('spam') || name.includes('junk')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`;
  }
  if (name.includes('archive')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>`;
  }
  if (name.includes('outbox')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"></path><polyline points="5 12 12 5 19 12"></polyline></svg>`;
  }
  if (name.includes('notification')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>`;
  }
  if (name.includes('template')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>`;
  }
  if (name.includes('snooze')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"></circle><polyline points="12 9 12 13 15 15"></polyline><path d="M5 3 2 6"></path><path d="M22 6l-3-3"></path></svg>`;
  }
  if (name.includes('newsletter')) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path></svg>`;
  }
  // Generic folder fallback
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;
}

// Folder names that get tucked away under the "More" collapsible section
const SECONDARY_FOLDER_KEYWORDS = ['outbox', 'notification', 'template', 'snooze', 'newsletter'];
let moreFoldersExpanded = false;

// Pinned virtual "All Mail" view - aggregated server-side across every real
// folder except Trash/Spam, since Zoho's API has no native cross-folder mode.
const ALL_MAIL_FOLDER_ID = '__all__';
const ALL_MAIL_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="14" height="12" rx="2"></rect><path d="M7 7V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"></path></svg>`;

function isSecondaryFolder(folderName) {
  const name = folderName.toLowerCase();
  return SECONDARY_FOLDER_KEYWORDS.some(keyword => name.includes(keyword));
}

// Build the "Continue with Zoho" button on the login screen
function buildOauthButton({ id, provider, label, href }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = id;
  btn.className = `btn-oauth btn-oauth-${provider}`;
  const icon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="24" height="24" rx="6" fill="#e2384d"></rect><path d="M6 17L14 7H8V6h9v1l-8 10h9v1H6v-1z" fill="#fff"></path></svg>';
  btn.innerHTML = `${icon}${label}`;
  btn.addEventListener('click', () => { window.location.href = href; });
  return btn;
}

// Initial API Status check - routes to Login/Connect screen or the Mail App
// based on state. Signing in and connecting Zoho Mail are the same step here
// (identity comes from the Zoho account's own email), so there's only one
// pre-app screen: authenticated+zohoConnected, or not.
async function init() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();

    state.authenticated = data.authenticated;
    state.zohoConnected = data.zohoConnected;
    state.emailAddress = data.zohoEmail;
    state.signature = data.signature || '';
    state.providers = data.providers || { zoho: false };

    loginScreen.style.display = 'none';
    appScreen.style.display = 'none';

    if (!state.authenticated || !state.zohoConnected) {
      renderLoginScreen();
    } else {
      appScreen.style.display = 'flex';

      // Update User Info
      userName.textContent = state.emailAddress.split('@')[0];
      userEmail.textContent = state.emailAddress;
      userAvatar.textContent = getAvatarText(state.emailAddress);

      updateSettingsAccountInfo(data);

      // Load mailbox folders, sending aliases, and storage usage
      await loadFolders();
      loadAliases();
      loadStorageInfo();
    }
  } catch (err) {
    console.error('Initialization failed:', err);
    showToast('Failed to connect to backend server.', 'error');
  }
}

function renderLoginScreen() {
  loginScreen.style.display = 'flex';

  loginOauthOptions.innerHTML = '';
  if (state.providers.zoho) {
    loginOauthOptions.appendChild(buildOauthButton({ id: 'btnContinueZoho', provider: 'zoho', label: 'Continue with Zoho', href: '/api/auth/zoho' }));
  }
  loginDivider.style.display = loginOauthOptions.children.length > 0 ? 'flex' : 'none';

  document.getElementById('redirectUriPlaceholder').textContent = `${window.location.origin}/oauth2callback`;

  // Signed in but Zoho got disconnected (e.g. from Settings) - offer a way out
  // besides reconnecting.
  btnSignOutFromLogin.style.display = state.authenticated ? 'inline-block' : 'none';
}

function formatJoinDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  return `Joined ${date.toLocaleDateString([], { month: 'long', year: 'numeric' })}`;
}

function updateSettingsAccountInfo(statusData) {
  const settingsAccountUsername = document.getElementById('settingsAccountUsername');
  const settingsAccountJoined = document.getElementById('settingsAccountJoined');
  const settingsZohoEmail = document.getElementById('settingsZohoEmail');
  const settingsZohoStatus = document.getElementById('settingsZohoStatus');

  settingsAccountUsername.textContent = statusData.email;
  settingsAccountJoined.textContent = formatJoinDate(statusData.createdAt);
  settingsZohoEmail.textContent = statusData.zohoEmail || 'Zoho Mail not connected';
  settingsZohoStatus.textContent = statusData.zohoConnected ? 'Connected' : 'Not connected';
}

btnSignOutFromLogin.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.reload();
});

// "Use my own Zoho API credentials" - stashes the credentials in a short-lived
// encrypted cookie server-side (there's no account to attach them to until the
// OAuth callback resolves an email address), then redirects to Zoho's consent
// screen using them.
setupForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const clientId = clientIdInput.value.trim();
  const clientSecret = clientSecretInput.value.trim();
  const region = regionSelect.value;

  try {
    const res = await fetch('/api/auth/zoho/byo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret, region })
    });

    const data = await res.json();
    if (data.success) {
      showToast('Redirecting to Zoho...', 'success');
      setTimeout(() => {
        window.location.href = '/api/auth/zoho/byo/start';
      }, 800);
    } else {
      showToast(data.error || 'Failed to save credentials.', 'error');
    }
  } catch (err) {
    showToast('Server request failed.', 'error');
  }
});

btnToggleAdvanced.addEventListener('click', () => {
  const isHidden = advancedSetup.style.display === 'none';
  advancedSetup.style.display = isHidden ? 'block' : 'none';
});

// Load folders
async function loadFolders() {
  folderList.innerHTML = `
    <li class="folder-item">
      <div class="folder-info">
        <span class="skeleton" style="width: 18px; height: 18px; border-radius: 4px;"></span>
        <span class="skeleton skeleton-text" style="width: 80px; margin-bottom: 0;"></span>
      </div>
    </li>
  `;

  try {
    const res = await fetch('/api/folders');
    const responseData = await res.json();

    if (responseData.status && responseData.status.code === 200) {
      state.folders = responseData.data;
      renderFolders();
      
      // Default to Inbox or first folder
      const inboxFolder = state.folders.find(f => f.folderName.toLowerCase().includes('inbox'));
      const defaultFolder = inboxFolder || state.folders[0];
      
      if (defaultFolder) {
        selectFolder(defaultFolder.folderId, defaultFolder.folderName);
      }
    } else {
      showToast('Failed to fetch Zoho folders.', 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('Error loading folders.', 'error');
  }
}

function buildFolderItem(folder) {
  const li = document.createElement('li');
  li.className = `folder-item ${state.activeFolderId === folder.folderId ? 'active' : ''}`;
  li.dataset.id = folder.folderId;
  li.dataset.name = folder.folderName;

  const icon = getFolderIcon(folder.folderName);
  const unreadCount = folder.unreadCount > 0
    ? `<span class="folder-badge">${folder.unreadCount}</span>`
    : '';

  li.innerHTML = `
    <div class="folder-info">
      ${icon}
      <span>${folder.folderName}</span>
    </div>
    ${unreadCount}
  `;

  li.addEventListener('click', () => {
    selectFolder(folder.folderId, folder.folderName);
  });

  return li;
}

function isExcludedFromAllMail(folderName) {
  const name = folderName.toLowerCase();
  return name.includes('trash') || name.includes('deleted') || name.includes('spam') || name.includes('junk');
}

function buildAllMailItem() {
  const li = document.createElement('li');
  li.className = `folder-item ${state.activeFolderId === ALL_MAIL_FOLDER_ID ? 'active' : ''}`;
  li.dataset.id = ALL_MAIL_FOLDER_ID;
  li.dataset.name = 'All Mail';

  const totalUnread = state.folders
    .filter(f => !isExcludedFromAllMail(f.folderName))
    .reduce((sum, f) => sum + (f.unreadCount || 0), 0);
  const unreadBadge = totalUnread > 0 ? `<span class="folder-badge">${totalUnread}</span>` : '';

  li.innerHTML = `
    <div class="folder-info">
      ${ALL_MAIL_ICON}
      <span>All Mail</span>
    </div>
    ${unreadBadge}
  `;

  li.addEventListener('click', () => {
    selectFolder(ALL_MAIL_FOLDER_ID, 'All Mail');
  });

  return li;
}

function renderFolders() {
  folderList.innerHTML = '';

  folderList.appendChild(buildAllMailItem());

  const primaryFolders = state.folders.filter(f => !isSecondaryFolder(f.folderName));
  const secondaryFolders = state.folders.filter(f => isSecondaryFolder(f.folderName));

  primaryFolders.forEach(folder => {
    folderList.appendChild(buildFolderItem(folder));
  });

  if (secondaryFolders.length === 0) {
    return;
  }

  // Keep "More" expanded automatically if the active folder lives inside it
  const activeIsSecondary = secondaryFolders.some(f => f.folderId === state.activeFolderId);
  if (activeIsSecondary) {
    moreFoldersExpanded = true;
  }

  const moreToggle = document.createElement('li');
  moreToggle.className = 'folder-item folder-more-toggle';
  moreToggle.innerHTML = `
    <div class="folder-info">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle><circle cx="5" cy="12" r="1"></circle></svg>
      <span>More</span>
    </div>
    <svg class="folder-more-chevron ${moreFoldersExpanded ? 'expanded' : ''}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
  `;
  moreToggle.addEventListener('click', () => {
    moreFoldersExpanded = !moreFoldersExpanded;
    renderFolders();
  });
  folderList.appendChild(moreToggle);

  const subListWrapper = document.createElement('li');
  subListWrapper.className = 'folder-sublist-wrapper';
  const subList = document.createElement('ul');
  subList.className = `folder-sublist ${moreFoldersExpanded ? 'expanded' : ''}`;
  secondaryFolders.forEach(folder => {
    subList.appendChild(buildFolderItem(folder));
  });
  subListWrapper.appendChild(subList);
  folderList.appendChild(subListWrapper);
}

// Normalize a Zoho "fromaddress" entry into a consistent { fromAddress, displayName, isDefault, mode } shape,
// since field naming can vary between primary mailbox, aliases, and external mailboxes.
function normalizeAlias(entry) {
  const fromAddress = entry.fromAddress || entry.mailId || entry.emailAddress || entry.email || '';
  const displayName = entry.displayName || entry.name || fromAddress;
  const isDefault = entry.isDefault === true || entry.isDefault === 'true' || entry.default === true;
  const mode = entry.mode || '';
  return { fromAddress, displayName, isDefault, mode };
}

// Zoho marks external relay mailboxes with mode "extmailbox", but plain aliases don't carry
// a flag - so we also treat any address on a different domain than the primary mailbox as external.
function markExternalAliases(aliases) {
  const primaryDomain = (state.emailAddress.split('@')[1] || '').toLowerCase();
  return aliases.map(a => ({
    ...a,
    isExternal: a.mode === 'extmailbox' || (a.fromAddress.split('@')[1] || '').toLowerCase() !== primaryDomain
  }));
}

// Load the aliases/addresses this Zoho account is allowed to send as
// Mail storage usage widget in the sidebar footer
async function loadStorageInfo() {
  const storageWidget = document.getElementById('storageWidget');
  const storagePercent = document.getElementById('storagePercent');
  const storageBarFill = document.getElementById('storageBarFill');
  const storageDetails = document.getElementById('storageDetails');

  try {
    const res = await fetch('/api/account/storage');
    const data = await res.json();
    if (!res.ok || !data.planMB) return; // leave the widget hidden rather than show bad data

    const usedGB = data.usedMB / 1024;
    const planGB = data.planMB / 1024;
    const percent = Math.min(100, Math.round((data.usedMB / data.planMB) * 100));

    storagePercent.textContent = `${percent}%`;
    storageBarFill.style.width = `${percent}%`;
    storageBarFill.classList.toggle('storage-warning', percent >= 75 && percent < 90);
    storageBarFill.classList.toggle('storage-critical', percent >= 90);
    storageDetails.textContent = `${usedGB < 1 ? usedGB.toFixed(2) : usedGB.toFixed(1)} GB of ${planGB.toFixed(0)} GB used`;
    storageWidget.style.display = 'flex';
  } catch (err) {
    console.error('Failed to load storage info:', err);
  }
}

async function loadAliases() {
  try {
    const res = await fetch('/api/aliases');
    const responseData = await res.json();

    const rawList = Array.isArray(responseData.data) ? responseData.data : [];
    let aliases = rawList.map(normalizeAlias).filter(a => a.fromAddress);

    if (aliases.length === 0) {
      aliases = [{ fromAddress: state.emailAddress, displayName: state.emailAddress, isDefault: true, mode: 'mailbox' }];
    }

    state.aliases = markExternalAliases(aliases);
    // Prefer the actual primary mailbox over aliases/external relays as the default sender
    const defaultAlias = state.aliases.find(a => a.fromAddress === state.emailAddress)
      || state.aliases.find(a => a.isDefault)
      || state.aliases.find(a => a.mode === 'mailbox')
      || state.aliases[0];
    state.activeAlias = defaultAlias.fromAddress;

    renderAliasPopover();
    updateProfileDisplay(defaultAlias);
  } catch (err) {
    console.error('Error loading aliases:', err);
    state.aliases = [{ fromAddress: state.emailAddress, displayName: state.emailAddress, isDefault: true, isExternal: false }];
    state.activeAlias = state.emailAddress;
    renderAliasPopover();
  }
}

// Reflect the currently active "send as" alias in the sidebar profile (avatar/name/email)
function updateProfileDisplay(alias) {
  userName.textContent = alias.displayName || alias.fromAddress;
  userEmail.textContent = alias.fromAddress;
  userAvatar.textContent = getAvatarText(alias.displayName || alias.fromAddress);
}

function renderAliasPopover() {
  aliasList.innerHTML = '';

  state.aliases.forEach(alias => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `alias-item ${state.activeAlias === alias.fromAddress ? 'active' : ''}`;
    const externalBadge = alias.isExternal ? '<span class="alias-item-badge">External</span>' : '';
    btn.innerHTML = `
      <span class="alias-item-info">
        <span class="alias-item-name">${alias.displayName}${externalBadge}</span>
        <span class="alias-item-email">${alias.fromAddress}</span>
      </span>
      <svg class="alias-item-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
    `;
    btn.addEventListener('click', () => {
      state.activeAlias = alias.fromAddress;
      renderAliasPopover();
      populateComposeFrom();
      updateProfileDisplay(alias);
      closeAliasPopover();
    });
    aliasList.appendChild(btn);
  });
}

function openAliasPopover() {
  aliasPopover.classList.add('open');
}

function closeAliasPopover() {
  aliasPopover.classList.remove('open');
}

btnUserProfile.addEventListener('click', (e) => {
  e.stopPropagation();
  aliasPopover.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (aliasPopover.classList.contains('open') && !aliasPopover.contains(e.target) && e.target !== btnUserProfile) {
    closeAliasPopover();
  }
});

// Populate the Compose modal's "From" alias selector
function populateComposeFrom() {
  composeFrom.innerHTML = '';
  state.aliases.forEach(alias => {
    const option = document.createElement('option');
    option.value = alias.fromAddress;
    option.textContent = `${alias.displayName} <${alias.fromAddress}>${alias.isExternal ? ' (External)' : ''}`;
    composeFrom.appendChild(option);
  });
  composeFrom.value = state.activeAlias || (state.aliases[0] && state.aliases[0].fromAddress) || '';
}

// Select folder and load messages
function isTrashFolder(folderName) {
  const name = (folderName || '').toLowerCase();
  return name.includes('trash') || name.includes('deleted');
}

function selectFolder(folderId, folderName) {
  state.activeFolderId = folderId;
  state.activeFolderName = folderName;
  currentFolderName.textContent = folderName;

  // Highlight active folder in sidebar list
  document.querySelectorAll('.folder-item').forEach(el => {
    if (el.dataset.id === folderId) {
      el.classList.add('active');
    } else {
      el.classList.remove('active');
    }
  });

  document.getElementById('btnEmptyTrash').style.display = isTrashFolder(folderName) ? 'flex' : 'none';

  loadEmails(folderId);
}

// Load Emails list
async function loadEmails(folderId) {
  // Render Skeletons
  mailItemsContainer.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    mailItemsContainer.innerHTML += `
      <div class="mail-item">
        <div class="mail-item-header">
          <div class="skeleton skeleton-text" style="width: 50%;"></div>
          <div class="skeleton skeleton-text" style="width: 20%;"></div>
        </div>
        <div class="skeleton skeleton-text medium"></div>
        <div class="skeleton skeleton-text" style="height: 24px; width: 100%;"></div>
      </div>
    `;
  }

  // Clear Detail Viewer
  detailContainer.style.display = 'none';
  detailPlaceholder.style.display = 'flex';
  state.activeMessageId = null;

  const url = folderId === ALL_MAIL_FOLDER_ID
    ? '/api/messages/all?limit=50'
    : `/api/messages?folderId=${folderId}&limit=50`;

  try {
    const res = await fetch(url);
    const responseData = await res.json();

    if (responseData.status && responseData.status.code === 200) {
      // Every message carries its own source folderId (needed to fetch its content
      // and to decrement the right folder's unread count) - the All Mail endpoint
      // already attaches this per-message; single-folder loads get it here.
      state.messages = (responseData.data || []).map(m => ({ ...m, folderId: m.folderId || folderId }));
      renderEmails(state.messages);
    } else {
      mailItemsContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Failed to load emails</div>';
    }
  } catch (err) {
    console.error(err);
    mailItemsContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Error fetching email list</div>';
  }
}

// Render emails list
function renderEmails(messages) {
  mailItemsContainer.innerHTML = '';
  
  if (messages.length === 0) {
    mailItemsContainer.innerHTML = '<div style="padding: 40px 20px; text-align: center; color: var(--text-muted); font-size: 0.9rem;">No emails in this folder.</div>';
    return;
  }
  
  messages.forEach(msg => {
    const isUnread = msg.status === 0; // 0 is unread, 1 is read
    const isSelected = state.activeMessageId === msg.messageId;
    
    const div = document.createElement('div');
    div.className = `mail-item ${isUnread ? 'unread' : ''} ${isSelected ? 'selected' : ''}`;
    div.dataset.id = msg.messageId;

    // msg.sender/subject/summary come straight from the email itself (attacker-controlled,
    // if the "attacker" is just whoever sent the mail) - escapeHtml() only makes text-node
    // content safe (it doesn't encode quotes), so the sender's `title` attribute is set via
    // the DOM API below instead of being interpolated into the HTML string.
    const senderRaw = msg.sender || '';
    const senderName = escapeHtml(senderRaw.split('<')[0].replace(/"/g, '').trim());
    const subject = escapeHtml(msg.subject || '(No Subject)');
    const summary = escapeHtml(msg.summary || '');

    div.innerHTML = `
      <div class="mail-item-header">
        <span class="mail-sender">${senderName}</span>
        <span class="mail-date">${formatDate(msg.receivedTime)}</span>
      </div>
      <div class="mail-title">${subject}</div>
      <div class="mail-summary">${summary}</div>
    `;
    div.querySelector('.mail-sender').setAttribute('title', senderRaw);

    div.addEventListener('click', () => {
      selectEmail(msg.messageId, isUnread);
    });

    mailItemsContainer.appendChild(div);
  });
}

// Email HTML bodies are attacker-controlled by definition - anyone who emails
// you can craft the markup. Sanitizing once here (rather than at each of the
// three places bodyHtml gets rendered - detail view, reply/forward quoting,
// and the compose prefill) means every downstream use of
// state.selectedEmailDetail.bodyHtml is already safe.
const EMAIL_SANITIZE_CONFIG = {
  FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
  FORBID_ATTR: ['srcdoc']
};

function sanitizeEmailHtml(html) {
  return DOMPurify.sanitize(html || '', EMAIL_SANITIZE_CONFIG);
}

// Select email message
async function selectEmail(messageId, wasUnread) {
  state.activeMessageId = messageId;
  
  // Highlight in list
  document.querySelectorAll('.mail-item').forEach(el => {
    if (el.dataset.id === messageId) {
      el.classList.add('selected');
      if (wasUnread) {
        el.classList.remove('unread');
      }
    } else {
      el.classList.remove('selected');
    }
  });

  // Render detail loader
  detailPlaceholder.style.display = 'none';
  detailContainer.style.display = 'flex';
  detailSubject.textContent = 'Loading...';
  detailSenderAvatar.textContent = '';
  detailSenderName.textContent = '';
  detailSenderEmail.textContent = '';
  detailDate.textContent = '';
  detailBody.innerHTML = `
    <div style="padding: 40px; display: flex; flex-direction: column; gap: 12px;">
      <div class="skeleton skeleton-text medium"></div>
      <div class="skeleton skeleton-text"></div>
      <div class="skeleton skeleton-text"></div>
      <div class="skeleton skeleton-text short"></div>
    </div>
  `;
  btnStarMessage.classList.remove('active');
  state.selectedEmailDetail = null;

  const sourceMessage = state.messages.find(m => m.messageId === messageId);
  const sourceFolderId = (sourceMessage && sourceMessage.folderId) || state.activeFolderId;

  try {
    const res = await fetch(`/api/messages/${messageId}/content?folderId=${sourceFolderId}`);
    const responseData = await res.json();

    if (responseData.status && responseData.status.code === 200) {
      const email = state.messages.find(m => m.messageId === messageId);

      detailSubject.textContent = email.subject || '(No Subject)';
      
      const senderClean = email.sender.replace(/"/g, '');
      const emailMatch = senderClean.match(/<([^>]+)>/);
      const sName = emailMatch ? senderClean.split('<')[0].trim() : senderClean;
      const sEmail = emailMatch ? emailMatch[1] : senderClean;
      
      const avatarFallback = getAvatarText(sName);
      detailSenderAvatar.textContent = avatarFallback;
      detailSenderName.textContent = sName;
      detailSenderEmail.textContent = sEmail;
      detailDate.textContent = formatDate(email.receivedTime);
      applyBimiAvatar(detailSenderAvatar, sEmail, avatarFallback, () => state.activeMessageId === messageId);

      // Inject body content (sanitized - see sanitizeEmailHtml)
      const bodyHtml = sanitizeEmailHtml(responseData.data.content);
      detailBody.innerHTML = bodyHtml;

      // Kept around for Reply/Forward/Delete/etc. so they don't need to re-fetch
      state.selectedEmailDetail = {
        messageId,
        folderId: sourceFolderId,
        subject: email.subject || '',
        senderName: sName,
        senderEmail: sEmail,
        bodyHtml,
        receivedTime: email.receivedTime
      };

      const isStarred = email.flagid === 'important' || email.flag === 'important';
      btnStarMessage.classList.toggle('active', isStarred);

      // If it was unread, update local unread counter in folder list (using the
      // message's own folder, since All Mail can show messages from any folder)
      if (wasUnread) {
        const folder = state.folders.find(f => f.folderId === sourceFolderId);
        if (folder && folder.unreadCount > 0) {
          folder.unreadCount -= 1;
          renderFolders();
        }
      }
    } else {
      detailBody.innerHTML = '<div style="padding: 40px; text-align: center; color: var(--danger);">Failed to retrieve email content.</div>';
    }
  } catch (err) {
    console.error(err);
    detailBody.innerHTML = '<div style="padding: 40px; text-align: center; color: var(--danger);">Error loading email body content.</div>';
  }
}

// --- Email action bar: star, reply/forward, delete, mark unread, report spam,
// print, download, show original. Only actions with a real Zoho Mail API behind
// them are here - see the conversation notes on what Gmail has that Zoho doesn't
// (blocking senders, filters, phishing reports, translation) and why those aren't faked. ---

function getSpamFolderId() {
  const spamFolder = state.folders.find(f => {
    const name = f.folderName.toLowerCase();
    return name.includes('spam') || name.includes('junk');
  });
  return spamFolder ? spamFolder.folderId : null;
}

btnStarMessage.addEventListener('click', async () => {
  if (!state.selectedEmailDetail) return;
  const nowStarred = !btnStarMessage.classList.contains('active');
  btnStarMessage.classList.toggle('active', nowStarred); // optimistic

  try {
    const res = await fetch(`/api/messages/${state.selectedEmailDetail.messageId}/star`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starred: nowStarred })
    });
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);
  } catch (err) {
    console.error('Failed to update star:', err);
    btnStarMessage.classList.toggle('active', !nowStarred); // revert
    showToast('Failed to update star.', 'error');
  }
});

// Quote the original message for Reply/Forward, matching common webmail formatting
function buildQuotedContent(detail, kind) {
  const dateStr = formatDate(detail.receivedTime);
  const header = kind === 'forward'
    ? `---------- Forwarded message ---------<br>From: ${escapeHtml(detail.senderName)} &lt;${escapeHtml(detail.senderEmail)}&gt;<br>Date: ${dateStr}<br>Subject: ${escapeHtml(detail.subject)}<br><br>`
    : `<br><br>On ${dateStr}, ${escapeHtml(detail.senderName)} &lt;${escapeHtml(detail.senderEmail)}&gt; wrote:<br>`;

  return `${header}<blockquote style="margin:0 0 0 8px; padding-left:12px; border-left:2px solid var(--border-color); color: var(--text-secondary);">${detail.bodyHtml}</blockquote>`;
}

function openComposeWithPrefill({ to, subject, bodyHtml }) {
  composeModal.style.display = 'flex';
  formatToolbar.classList.remove('hidden');
  btnToggleFormat.classList.add('active');
  composeAttachments = [];
  renderAttachmentChips();
  populateComposeFrom();

  composeTo.value = to || '';
  composeSubject.value = subject || '';
  composeContent.innerHTML = bodyHtml || '';

  if (to) {
    composeSubject.focus();
  } else {
    composeTo.focus();
  }
}

function replyToCurrentEmail() {
  const detail = state.selectedEmailDetail;
  if (!detail) return;
  const subject = detail.subject.toLowerCase().startsWith('re:') ? detail.subject : `Re: ${detail.subject}`;
  openComposeWithPrefill({ to: detail.senderEmail, subject, bodyHtml: buildQuotedContent(detail, 'reply') });
}

function forwardCurrentEmail() {
  const detail = state.selectedEmailDetail;
  if (!detail) return;
  const subject = detail.subject.toLowerCase().startsWith('fwd:') ? detail.subject : `Fwd: ${detail.subject}`;
  openComposeWithPrefill({ to: '', subject, bodyHtml: buildQuotedContent(detail, 'forward') });
}

btnQuickReply.addEventListener('click', replyToCurrentEmail);

btnDetailMore.addEventListener('click', (e) => {
  e.stopPropagation();
  detailMoreMenu.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (detailMoreMenu.classList.contains('open') && !detailMoreMenu.contains(e.target) && e.target !== btnDetailMore) {
    detailMoreMenu.classList.remove('open');
  }
});

document.getElementById('btnMenuReply').addEventListener('click', () => {
  detailMoreMenu.classList.remove('open');
  replyToCurrentEmail();
});

document.getElementById('btnMenuForward').addEventListener('click', () => {
  detailMoreMenu.classList.remove('open');
  forwardCurrentEmail();
});

// Delete (moves to Trash)
const deleteMessageModal = document.getElementById('deleteMessageModal');
const btnDeleteMessageConfirm = document.getElementById('btnDeleteMessageConfirm');

document.getElementById('btnMenuDelete').addEventListener('click', () => {
  detailMoreMenu.classList.remove('open');
  if (state.selectedEmailDetail) deleteMessageModal.style.display = 'flex';
});
document.getElementById('btnDeleteMessageClose').addEventListener('click', () => { deleteMessageModal.style.display = 'none'; });
document.getElementById('btnDeleteMessageCancel').addEventListener('click', () => { deleteMessageModal.style.display = 'none'; });
deleteMessageModal.addEventListener('click', (e) => {
  if (e.target === deleteMessageModal) deleteMessageModal.style.display = 'none';
});

btnDeleteMessageConfirm.addEventListener('click', async () => {
  const detail = state.selectedEmailDetail;
  if (!detail) return;

  btnDeleteMessageConfirm.disabled = true;
  btnDeleteMessageConfirm.textContent = 'Deleting...';

  try {
    const res = await fetch(`/api/messages/${detail.messageId}?folderId=${detail.folderId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);

    showToast('Email moved to Trash.', 'success');
    state.messages = state.messages.filter(m => m.messageId !== detail.messageId);
    renderEmails(state.messages);
    detailContainer.style.display = 'none';
    detailPlaceholder.style.display = 'flex';
    state.activeMessageId = null;
    state.selectedEmailDetail = null;
  } catch (err) {
    console.error('Delete failed:', err);
    showToast('Failed to delete email.', 'error');
  } finally {
    deleteMessageModal.style.display = 'none';
    btnDeleteMessageConfirm.disabled = false;
    btnDeleteMessageConfirm.textContent = 'Delete';
  }
});

// Empty Trash - permanently deletes everything in Trash on the actual Zoho account
const emptyTrashModal = document.getElementById('emptyTrashModal');
const btnEmptyTrash = document.getElementById('btnEmptyTrash');
const btnEmptyTrashConfirm = document.getElementById('btnEmptyTrashConfirm');

btnEmptyTrash.addEventListener('click', () => {
  emptyTrashModal.style.display = 'flex';
});
document.getElementById('btnEmptyTrashModalClose').addEventListener('click', () => { emptyTrashModal.style.display = 'none'; });
document.getElementById('btnEmptyTrashCancel').addEventListener('click', () => { emptyTrashModal.style.display = 'none'; });
emptyTrashModal.addEventListener('click', (e) => {
  if (e.target === emptyTrashModal) emptyTrashModal.style.display = 'none';
});

btnEmptyTrashConfirm.addEventListener('click', async () => {
  btnEmptyTrashConfirm.disabled = true;
  btnEmptyTrashConfirm.textContent = 'Emptying...';

  try {
    const res = await fetch('/api/trash/empty', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Server responded with ${res.status}`);

    showToast(
      data.failedCount > 0
        ? `Deleted ${data.deletedCount} of ${data.totalFound} messages (${data.failedCount} failed).`
        : `Trash emptied - ${data.deletedCount} message${data.deletedCount === 1 ? '' : 's'} permanently deleted.`,
      data.failedCount > 0 ? 'error' : 'success'
    );

    // Just refresh the (now-empty) Trash list - loadFolders() would re-select the
    // default folder and navigate the user away from Trash, which we don't want here.
    if (state.activeFolderId) {
      loadEmails(state.activeFolderId);
    }
  } catch (err) {
    console.error('Empty trash failed:', err);
    showToast('Failed to empty Trash.', 'error');
  } finally {
    emptyTrashModal.style.display = 'none';
    btnEmptyTrashConfirm.disabled = false;
    btnEmptyTrashConfirm.textContent = 'Empty Trash';
  }
});

// Mark as unread
document.getElementById('btnMenuMarkUnread').addEventListener('click', async () => {
  detailMoreMenu.classList.remove('open');
  const detail = state.selectedEmailDetail;
  if (!detail) return;

  try {
    const res = await fetch(`/api/messages/${detail.messageId}/read-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: false })
    });
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);

    showToast('Marked as unread.', 'success');
    const listItem = document.querySelector(`.mail-item[data-id="${detail.messageId}"]`);
    if (listItem) listItem.classList.add('unread');
    const folder = state.folders.find(f => f.folderId === detail.folderId);
    if (folder) {
      folder.unreadCount = (folder.unreadCount || 0) + 1;
      renderFolders();
    }
    detailContainer.style.display = 'none';
    detailPlaceholder.style.display = 'flex';
    state.activeMessageId = null;
  } catch (err) {
    console.error('Failed to mark unread:', err);
    showToast('Failed to mark as unread.', 'error');
  }
});

// Report spam (moves to the Spam/Junk folder)
document.getElementById('btnMenuReportSpam').addEventListener('click', async () => {
  detailMoreMenu.classList.remove('open');
  const detail = state.selectedEmailDetail;
  if (!detail) return;

  const spamFolderId = getSpamFolderId();
  if (!spamFolderId) {
    showToast('Could not find a Spam/Junk folder on this account.', 'error');
    return;
  }

  try {
    const res = await fetch(`/api/messages/${detail.messageId}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destFolderId: spamFolderId })
    });
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);

    showToast('Reported as spam.', 'success');
    state.messages = state.messages.filter(m => m.messageId !== detail.messageId);
    renderEmails(state.messages);
    detailContainer.style.display = 'none';
    detailPlaceholder.style.display = 'flex';
    state.activeMessageId = null;
    state.selectedEmailDetail = null;
  } catch (err) {
    console.error('Report spam failed:', err);
    showToast('Failed to report as spam.', 'error');
  }
});

// Print (scoped to just the email body via @media print CSS)
document.getElementById('btnMenuPrint').addEventListener('click', () => {
  detailMoreMenu.classList.remove('open');
  window.print();
});

// Download message as a real .eml (Zoho's raw MIME source)
document.getElementById('btnMenuDownload').addEventListener('click', async () => {
  detailMoreMenu.classList.remove('open');
  const detail = state.selectedEmailDetail;
  if (!detail) return;

  try {
    const res = await fetch(`/api/messages/${detail.messageId}/original`);
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);
    const text = await res.text();

    const blob = new Blob([text], { type: 'message/rfc822' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(detail.subject || 'message').replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.eml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Download failed:', err);
    showToast('Failed to download message.', 'error');
  }
});

// Show original (raw MIME source, same endpoint as Download)
const showOriginalModal = document.getElementById('showOriginalModal');
const showOriginalContent = document.getElementById('showOriginalContent');

document.getElementById('btnMenuShowOriginal').addEventListener('click', async () => {
  detailMoreMenu.classList.remove('open');
  const detail = state.selectedEmailDetail;
  if (!detail) return;

  showOriginalContent.textContent = 'Loading...';
  showOriginalModal.style.display = 'flex';

  try {
    const res = await fetch(`/api/messages/${detail.messageId}/original`);
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);
    showOriginalContent.textContent = await res.text();
  } catch (err) {
    console.error('Failed to load original message:', err);
    showOriginalContent.textContent = 'Failed to load the original message.';
  }
});

document.getElementById('btnShowOriginalClose').addEventListener('click', () => {
  showOriginalModal.style.display = 'none';
});

showOriginalModal.addEventListener('click', (e) => {
  if (e.target === showOriginalModal) showOriginalModal.style.display = 'none';
});

// Compose Email & Rich Text Editor Logic
const formatToolbar = document.getElementById('formatToolbar');
const btnToggleFormat = document.getElementById('btnToggleFormat');

// Rich Text helper
function formatDoc(cmd, value = null) {
  document.execCommand(cmd, false, value);
  composeContent.focus();
  updateButtonStates();
}

// Update font styles or list states dynamically
function updateButtonStates() {
  // Bold
  document.getElementById('btnBold').classList.toggle('active', document.queryCommandState('bold'));
  // Italic
  document.getElementById('btnItalic').classList.toggle('active', document.queryCommandState('italic'));
  // Underline
  document.getElementById('btnUnderline').classList.toggle('active', document.queryCommandState('underline'));
}

// Selection changes update toolbar button states
composeContent.addEventListener('keyup', updateButtonStates);
composeContent.addEventListener('mouseup', updateButtonStates);

// Formatting buttons listeners
document.getElementById('btnBold').addEventListener('click', () => formatDoc('bold'));
document.getElementById('btnItalic').addEventListener('click', () => formatDoc('italic'));
document.getElementById('btnUnderline').addEventListener('click', () => formatDoc('underline'));

document.getElementById('foreColor').addEventListener('input', (e) => {
  formatDoc('foreColor', e.target.value);
});

document.getElementById('fontName').addEventListener('change', (e) => {
  formatDoc('fontName', e.target.value);
});

document.getElementById('fontSize').addEventListener('change', (e) => {
  formatDoc('fontSize', e.target.value);
});

document.getElementById('btnAlignLeft').addEventListener('click', () => formatDoc('justifyLeft'));
document.getElementById('btnAlignCenter').addEventListener('click', () => formatDoc('justifyCenter'));
document.getElementById('btnAlignRight').addEventListener('click', () => formatDoc('justifyRight'));

document.getElementById('btnListOl').addEventListener('click', () => formatDoc('insertOrderedList'));
document.getElementById('btnListUl').addEventListener('click', () => formatDoc('insertUnorderedList'));
document.getElementById('btnOutdent').addEventListener('click', () => formatDoc('outdent'));
document.getElementById('btnIndent').addEventListener('click', () => formatDoc('indent'));
document.getElementById('btnQuote').addEventListener('click', () => formatDoc('formatBlock', 'blockquote'));
document.getElementById('btnClearFormat').addEventListener('click', () => formatDoc('removeFormat'));

// Insert link action
document.getElementById('btnInsertLink').addEventListener('click', () => {
  const url = prompt('Enter Link URL (e.g. https://google.com):');
  if (url) {
    formatDoc('createLink', url.startsWith('http') ? url : 'https://' + url);
  }
});

// Toggle formatting toolbar
btnToggleFormat.addEventListener('click', () => {
  formatToolbar.classList.toggle('hidden');
  btnToggleFormat.classList.toggle('active');
});

// --- Attach files ---
const fileAttachInput = document.getElementById('fileAttachInput');
const attachmentChips = document.getElementById('attachmentChips');
let composeAttachments = []; // { id, name, storeName, attachmentPath, attachmentName, uploading }

function renderAttachmentChips() {
  attachmentChips.innerHTML = '';
  composeAttachments.forEach(att => {
    const chip = document.createElement('div');
    chip.className = `attachment-chip ${att.uploading ? 'uploading' : ''}`;
    chip.innerHTML = `
      <span class="attachment-chip-name" title="${att.name}">${att.uploading ? 'Uploading ' : ''}${att.name}</span>
      <button type="button" class="attachment-chip-remove" aria-label="Remove attachment">&times;</button>
    `;
    chip.querySelector('.attachment-chip-remove').addEventListener('click', () => {
      composeAttachments = composeAttachments.filter(a => a.id !== att.id);
      renderAttachmentChips();
    });
    attachmentChips.appendChild(chip);
  });
}

document.getElementById('btnAttachFiles').addEventListener('click', () => fileAttachInput.click());

fileAttachInput.addEventListener('change', async () => {
  const files = Array.from(fileAttachInput.files || []);
  fileAttachInput.value = ''; // allow re-selecting the same file later

  for (const file of files) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pending = { id, name: file.name, uploading: true };
    composeAttachments.push(pending);
    renderAttachmentChips();

    try {
      const res = await fetch(`/api/messages/attachments?fileName=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
      });
      const data = await res.json();
      const uploaded = data.data && (Array.isArray(data.data) ? data.data[0] : data.data);

      if (!res.ok || !uploaded || !uploaded.storeName) {
        throw new Error((data.details && data.details.status && data.details.status.description) || data.error || 'Upload failed');
      }

      const idx = composeAttachments.findIndex(a => a.id === id);
      if (idx !== -1) {
        composeAttachments[idx] = {
          id,
          name: file.name,
          uploading: false,
          storeName: uploaded.storeName,
          attachmentPath: uploaded.attachmentPath,
          attachmentName: uploaded.attachmentName || file.name
        };
      }
    } catch (err) {
      console.error('Attachment upload failed:', err);
      showToast(`Failed to attach ${file.name}.`, 'error');
      composeAttachments = composeAttachments.filter(a => a.id !== id);
    }
    renderAttachmentChips();
  }
});

// --- Insert photo (inline, embedded as a data URI - no upload needed) ---
const filePhotoInput = document.getElementById('filePhotoInput');
document.getElementById('btnInsertPhoto').addEventListener('click', () => filePhotoInput.click());

filePhotoInput.addEventListener('change', () => {
  const file = filePhotoInput.files && filePhotoInput.files[0];
  filePhotoInput.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    composeContent.focus();
    document.execCommand('insertImage', false, reader.result);
  };
  reader.readAsDataURL(file);
});

// --- Insert emoji ---
const EMOJI_LIST = ['😀','😂','😅','😊','😍','😘','😎','🤔','😴','😢','😭','😡','👍','👎','🙏','👏','🎉','🔥','💯','✅','❌','⭐','❤️','💡','📌','📎','📅','⏰','🚀','🙌'];
const emojiPopover = document.getElementById('emojiPopover');
emojiPopover.innerHTML = EMOJI_LIST.map(e => `<button type="button">${e}</button>`).join('');

const btnInsertEmoji = document.getElementById('btnInsertEmoji');
btnInsertEmoji.addEventListener('click', (e) => {
  e.stopPropagation();
  emojiPopover.classList.toggle('open');
});

emojiPopover.addEventListener('click', (e) => {
  if (e.target.tagName === 'BUTTON') {
    composeContent.focus();
    document.execCommand('insertText', false, e.target.textContent);
    emojiPopover.classList.remove('open');
  }
});

document.addEventListener('click', (e) => {
  if (emojiPopover.classList.contains('open') && !emojiPopover.contains(e.target) && e.target !== btnInsertEmoji) {
    emojiPopover.classList.remove('open');
  }
});

// --- Insert signature ---
document.getElementById('btnInsertSignature').addEventListener('click', () => {
  if (!state.signature) {
    showToast('No signature saved yet - add one in Settings.', 'error');
    return;
  }
  composeContent.focus();
  document.execCommand('insertHTML', false, state.signature);
});

// --- More options -> remove all formatting from the whole message ---
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

document.getElementById('btnMoreOptions').addEventListener('click', () => {
  const plainLines = composeContent.innerText.split('\n');
  composeContent.innerHTML = plainLines.map(escapeHtml).join('<br>');
  showToast('Formatting removed.', 'success');
});

// --- Save as Draft (send-arrow dropdown) ---
const sendOptionsMenu = document.getElementById('sendOptionsMenu');
const btnSendArrow = document.getElementById('btnSendArrow');

btnSendArrow.addEventListener('click', (e) => {
  e.stopPropagation();
  sendOptionsMenu.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (sendOptionsMenu.classList.contains('open') && !sendOptionsMenu.contains(e.target) && e.target !== btnSendArrow) {
    sendOptionsMenu.classList.remove('open');
  }
});

document.getElementById('btnSaveDraft').addEventListener('click', () => {
  sendOptionsMenu.classList.remove('open');
  submitCompose('draft');
});

// Show modal
btnCompose.addEventListener('click', () => {
  composeModal.style.display = 'flex';
  // Ensure formatting toolbar is active and visible by default
  formatToolbar.classList.remove('hidden');
  btnToggleFormat.classList.add('active');
  composeContent.innerHTML = ''; // Clear previous content
  composeAttachments = [];
  renderAttachmentChips();
  populateComposeFrom();
  composeTo.focus();
});

function closeCompose() {
  composeModal.style.display = 'none';
  composeForm.reset();
  composeContent.innerHTML = '';
  composeAttachments = [];
  renderAttachmentChips();
}

btnComposeClose.addEventListener('click', closeCompose);
const btnComposeDiscard = document.getElementById('btnComposeDiscard');
if (btnComposeDiscard) {
  btnComposeDiscard.addEventListener('click', closeCompose);
}

// Handle Send / Save as Draft - shared by the form submit and the send-arrow's
// "Save as Draft" menu item.
async function submitCompose(mode) {
  const fromAddress = composeFrom.value.trim();
  const toAddress = composeTo.value.trim();
  const subject = composeSubject.value.trim();
  const content = composeContent.innerHTML; // Get rich HTML content instead of plaintext

  if (!content.trim() || content === '<br>') {
    showToast('Please type some content for your message.', 'error');
    return;
  }
  if (composeAttachments.some(a => a.uploading)) {
    showToast('Please wait for attachments to finish uploading.', 'error');
    return;
  }

  const btnSendMain = composeForm.querySelector('.btn-send-main');
  const oldText = btnSendMain.textContent;

  btnSendMain.disabled = true;
  btnSendArrow.disabled = true;
  btnSendMain.textContent = mode === 'draft' ? 'Saving...' : 'Sending...';

  try {
    const res = await fetch('/api/messages/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromAddress,
        toAddress,
        subject,
        content,
        mode,
        attachments: composeAttachments.filter(a => a.storeName)
      })
    });

    const data = await res.json();
    if (data.status && data.status.code === 200) {
      showToast(mode === 'draft' ? 'Draft saved.' : 'Email sent successfully!', 'success');
      closeCompose();
    } else {
      showToast(data.details?.status?.description || data.error || 'Failed to send email.', 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('Failed to send email request.', 'error');
  } finally {
    btnSendMain.disabled = false;
    btnSendArrow.disabled = false;
    btnSendMain.textContent = oldText;
  }
}

composeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  submitCompose();
});

// Search functionality (filtering the current email list locally)
searchInput.addEventListener('input', (e) => {
  const query = e.target.value.toLowerCase().trim();
  
  if (!query) {
    renderEmails(state.messages);
    return;
  }
  
  const filtered = state.messages.filter(msg => {
    return (
      (msg.sender && msg.sender.toLowerCase().includes(query)) ||
      (msg.subject && msg.subject.toLowerCase().includes(query)) ||
      (msg.summary && msg.summary.toLowerCase().includes(query))
    );
  });
  
  renderEmails(filtered);
});

// Sign Out - uses an in-app modal instead of window.confirm(), since native
// dialogs are unreliable inside some embedded webview contexts.
const disconnectModal = document.getElementById('disconnectModal');
const btnDisconnectModalClose = document.getElementById('btnDisconnectModalClose');
const btnDisconnectCancel = document.getElementById('btnDisconnectCancel');
const btnDisconnectConfirm = document.getElementById('btnDisconnectConfirm');

function closeDisconnectModal() {
  disconnectModal.style.display = 'none';
}

btnDisconnect.addEventListener('click', () => {
  disconnectModal.style.display = 'flex';
});

document.getElementById('btnSignOutSettings').addEventListener('click', () => {
  disconnectModal.style.display = 'flex';
});

btnDisconnectModalClose.addEventListener('click', closeDisconnectModal);
btnDisconnectCancel.addEventListener('click', closeDisconnectModal);

disconnectModal.addEventListener('click', (e) => {
  if (e.target === disconnectModal) {
    closeDisconnectModal();
  }
});

btnDisconnectConfirm.addEventListener('click', async () => {
  btnDisconnectConfirm.disabled = true;
  btnDisconnectConfirm.textContent = 'Signing out...';

  try {
    const res = await fetch('/api/logout', { method: 'POST' });
    if (!res.ok) {
      throw new Error(`Server responded with ${res.status}`);
    }
    showToast('Signed out.', 'success');
    setTimeout(() => {
      window.location.reload();
    }, 800);
  } catch (err) {
    console.error('Sign out failed:', err);
    showToast('Sign out request failed.', 'error');
    btnDisconnectConfirm.disabled = false;
    btnDisconnectConfirm.textContent = 'Sign Out';
  }
});

// Disconnect Zoho Mail (from Settings) - separate from signing out; unlinks the
// Zoho connection but keeps the account and session intact.
const disconnectZohoModal = document.getElementById('disconnectZohoModal');
const btnDisconnectZoho = document.getElementById('btnDisconnectZoho');
const btnDisconnectZohoModalClose = document.getElementById('btnDisconnectZohoModalClose');
const btnDisconnectZohoCancel = document.getElementById('btnDisconnectZohoCancel');
const btnDisconnectZohoConfirm = document.getElementById('btnDisconnectZohoConfirm');

function closeDisconnectZohoModal() {
  disconnectZohoModal.style.display = 'none';
}

btnDisconnectZoho.addEventListener('click', () => {
  disconnectZohoModal.style.display = 'flex';
});

btnDisconnectZohoModalClose.addEventListener('click', closeDisconnectZohoModal);
btnDisconnectZohoCancel.addEventListener('click', closeDisconnectZohoModal);

disconnectZohoModal.addEventListener('click', (e) => {
  if (e.target === disconnectZohoModal) {
    closeDisconnectZohoModal();
  }
});

btnDisconnectZohoConfirm.addEventListener('click', async () => {
  btnDisconnectZohoConfirm.disabled = true;
  btnDisconnectZohoConfirm.textContent = 'Disconnecting...';

  try {
    const res = await fetch('/api/account/disconnect-zoho', { method: 'POST' });
    if (!res.ok) {
      throw new Error(`Server responded with ${res.status}`);
    }
    showToast('Zoho Mail disconnected.', 'success');
    setTimeout(() => {
      window.location.reload();
    }, 800);
  } catch (err) {
    console.error('Disconnect Zoho failed:', err);
    showToast('Failed to disconnect Zoho Mail.', 'error');
    btnDisconnectZohoConfirm.disabled = false;
    btnDisconnectZohoConfirm.textContent = 'Disconnect Zoho Mail';
  }
});
