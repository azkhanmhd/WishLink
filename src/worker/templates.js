import { VIBES } from './constants.js';
import { TEMPLATE_LAYOUTS, normalizeLayoutKey } from './template-registry.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Strip protocol (http:// or https://) from a URL string
function stripProtocol(urlStr) {
  if (urlStr.startsWith('https://')) {
    return urlStr.slice('https://'.length);
  }
  if (urlStr.startsWith('http://')) {
    return urlStr.slice('http://'.length);
  }
  return urlStr;
}

// Strip trailing slash from a string
function stripTrailingSlash(urlStr) {
  if (urlStr.endsWith('/')) {
    return urlStr.slice(0, -1);
  }
  return urlStr;
}

export function renderRecipientPage({ wish, baseUrl, appName, communityUrl, template = null }) {
  const vibe = VIBES[wish.vibe] || VIBES.polaroid;
  const layoutKey = normalizeLayoutKey(template?.card_style || wish.layout_key) || 'polaroid';
  const layout = TEMPLATE_LAYOUTS[layoutKey];
  const safeName = escapeHtml(wish.recipient_name);
  const title = `Happy Birthday ${safeName}! 🎂 — ${escapeHtml(appName)}`;
  const description = `Tap to unwrap ${safeName}'s birthday surprise made with ${escapeHtml(appName)}.`;
  const baseNoProto = stripProtocol(baseUrl);
  const ogImageUrl = `${baseNoProto}${template?.og_image_key?.startsWith('/og/') ? template.og_image_key : vibe.ogImage}`;
  const publicSlug = wish.public_slug || wish.id;
  const pageUrl = `${baseNoProto}/${publicSlug}`;
  const displayHost = stripTrailingSlash(baseNoProto);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${title}</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}" />
  <meta property="og:url" content="${escapeHtml(pageUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body class="recipient-body vibe-${escapeHtml(vibe.id)} layout-${escapeHtml(layoutKey)}" data-wish-id="${escapeHtml(publicSlug)}" data-community-url="${escapeHtml(communityUrl)}">
  <header class="top-header glass-subtle">
    <a href="/" class="brand" aria-label="${escapeHtml(appName)} Home">
      <span class="brand-dot"></span>
      <span class="brand-name">${escapeHtml(appName)}</span>
    </a>
    <div class="header-right">
      <span class="site-address-pill" title="Short link for screen recordings">${escapeHtml(displayHost)}</span>
      <button id="muteBtn" class="icon-btn hidden" type="button" aria-label="Toggle sound" title="Mute / Unmute">🔊</button>
    </div>
  </header>

  <main id="recipientRoot" class="recipient-main">
    <!-- Stage 1: Unwrap Gate -->
    <section id="unwrapStage" class="stage glass-card unwrap-card">
      <div class="gift-pulse" aria-hidden="true">🎁</div>
      <p class="eyebrow">A Birthday Surprise For</p>
      <h1 class="recipient-title">${safeName}</h1>
      <p class="muted-text">Turn your sound on &amp; tap below to unwrap</p>
      <button id="unwrapBtn" class="btn-primary btn-lg" type="button">
        Tap to Open ${safeName}'s Birthday Surprise 🎁
      </button>
      <p class="recording-hint">Made on <strong>${escapeHtml(displayHost)}</strong></p>
    </section>

    <!-- Stage 2: Cake & Candle -->
    <section id="cakeStage" class="stage glass-card cake-card hidden">
      <p class="eyebrow">Make a Wish, ${safeName}</p>
      <h2 class="stage-heading">Tap the candle to blow it out!</h2>
      <button id="cakeBtn" class="cake-interactive" type="button" aria-label="Blow out the birthday candle">
        <div class="candle">
          <div id="candleFlame" class="flame"></div>
        </div>
        <div class="cake-top"></div>
        <div class="cake-base">🎂</div>
      </button>
      <p id="cakeStatus" class="muted-text">Tap the flame ✨</p>
    </section>

    <!-- Stage 3: Slideshow & Note -->
    <section id="storyStage" class="stage hidden">
      <div class="story-card glass-card">
        <div class="story-header">
          <span class="vibe-badge">${escapeHtml(template?.label || layout.label)}</span>
          <span id="slideCounter" class="muted-text"></span>
        </div>

        ${layout.renderer === 'reasons-envelope' ? `<section class="reasons-envelope-panel" aria-label="Birthday note and reasons">
          <div class="envelope-art" aria-hidden="true"><span>💌</span></div>
          <p class="eyebrow">A note from ${escapeHtml(wish.sender_name || 'Someone special')} to ${safeName}</p>
          <p id="envelopeNote" class="envelope-note"></p>
          <button id="reasonsRevealBtn" class="btn-primary" type="button">Open your six little reasons ✨</button>
          <div id="reasonsGrid" class="reasons-grid hidden" aria-live="polite"></div>
        </section>` : ''}

        <div id="slideshowFrame" class="slideshow-frame">
          <img id="slideImage" class="slide-image" alt="Birthday memory" />
          <button id="prevSlideBtn" class="slide-nav slide-prev" type="button" aria-label="Previous photo">‹</button>
          <button id="nextSlideBtn" class="slide-nav slide-next" type="button" aria-label="Next photo">›</button>
        </div>
        <div id="slideDots" class="slide-dots"></div>

        <blockquote id="wishMessage" class="wish-note hidden"></blockquote>

        <div class="story-footer-cta">
          <a id="createOwnBtn" href="/" class="btn-primary btn-full">Create your own WishLink ✨</a>
          <a id="communityJoinBtn" href="${escapeHtml(communityUrl)}" target="_blank" rel="noopener noreferrer" class="community-card glass-subtle">
            <span>🎮 Want early access to our upcoming game &amp; new templates?</span>
            <strong>Join the community →</strong>
          </a>
          <div class="recipient-meta-row">
            <span class="recording-hint">${escapeHtml(displayHost)}</span>
            <button id="reportBtn" class="text-btn-danger" type="button">Report</button>
          </div>
        </div>
      </div>
    </section>
  </main>

  <canvas id="confettiCanvas" class="confetti-canvas" aria-hidden="true"></canvas>

  <!-- Report Modal -->
  <div id="reportModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="reportTitle">
    <div class="modal-card glass-card">
      <h3 id="reportTitle">Report this WishLink</h3>
      <p class="muted-text">If this page contains abusive or inappropriate content, submit a report for immediate review.</p>
      <textarea id="reportReason" class="input-field" maxlength="200" rows="3" placeholder="Optional reason..."></textarea>
      <div class="modal-actions">
        <button id="cancelReportBtn" class="btn-secondary" type="button">Cancel</button>
        <button id="confirmReportBtn" class="btn-danger" type="button">Submit Report</button>
      </div>
    </div>
  </div>

  <script src="/recipient.js" defer></script>
</body>
</html>`;
}

export function renderUnavailablePage({ appName, reason = 'expired' }) {
  const heading =
    reason === 'hidden'
      ? 'This WishLink is currently unavailable'
      : 'This WishLink has expired or been removed';
  const sub =
    reason === 'hidden'
      ? 'This wish has been temporarily hidden pending moderation review.'
      : 'WishLinks automatically expire after 3 days to protect everyone’s privacy.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WishLink Unavailable — ${escapeHtml(appName)}</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body class="recipient-body">
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">${escapeHtml(appName)}</span>
    </a>
    <span class="badge-pill">Free • No Login</span>
  </header>
  <main class="recipient-main">
    <section class="stage glass-card unwrap-card">
      <div class="gift-pulse" aria-hidden="true">🫧</div>
      <h1 class="stage-heading">${escapeHtml(heading)}</h1>
      <p class="muted-text">${escapeHtml(sub)}</p>
      <a href="/" class="btn-primary btn-lg">Create your own WishLink ✨</a>
    </section>
  </main>
</body>
</html>`;
}

export function renderLegalPage({ appName, contactEmail, type }) {
  const isPrivacy = type === 'privacy';
  const title = isPrivacy ? 'Privacy Policy' : 'Terms of Service';
  const safeEmail = escapeHtml(contactEmail);

  const body = isPrivacy
    ? `
      <h1>Privacy Policy</h1>
      <p class="muted-text">Last updated: December 21, 2026</p>
      <h2>1. Zero-Login &amp; Minimal Data</h2>
      <p>${escapeHtml(appName)} requires no account or login. We store only the recipient name, relationship tag, vibe, optional birthday note, and uploaded photos needed to display your wish.</p>
      <h2>2. Automatic Metadata Stripping</h2>
      <p>Photos are re-encoded in your browser before upload, stripping EXIF metadata including GPS location.</p>
      <h2>3. 30-Day Auto-Expiry &amp; Instant Delete</h2>
      <p>Every WishLink is automatically deleted after 3 days (unpublished drafts expire after 1 hour). Creators can also delete a wish immediately using the Delete button on the share screen.</p>
      <h2>4. Abuse Prevention &amp; No Indexing</h2>
      <p>Wish pages include <code>noindex, nofollow</code> headers and are never listed in a public gallery. IP addresses are one-way hashed solely for daily rate-limiting.</p>
      <h2>5. Contact</h2>
      <p>Questions or takedown requests? Email <a href="mailto:${safeEmail}">${safeEmail}</a>.</p>
    `
    : `
      <h1>Terms of Service</h1>
      <p class="muted-text">Last updated: December 21, 2026</p>
      <h2>1. Content Responsibility</h2>
      <p>By uploading photos or text to ${escapeHtml(appName)}, you confirm that you have the right to share them and that they do not violate any laws or third-party rights.</p>
      <h2>2. Prohibited Content</h2>
      <p>Illegal imagery, non-consensual intimate content, harassment, hate speech, and spam are strictly prohibited and will be permanently purged.</p>
      <h2>3. Service Availability</h2>
      <p>${escapeHtml(appName)} is provided free of charge as-is. Wishes automatically expire after 3 days and may be removed after review or if storage limits are reached.</p>
      <h2>4. Contact</h2>
      <p>Report issues or legal inquiries to <a href="mailto:${safeEmail}">${safeEmail}</a>.</p>
    `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — ${escapeHtml(appName)}</title>
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">${escapeHtml(appName)}</span>
    </a>
    <span class="badge-pill">Free • No Login</span>
  </header>
  <main class="legal-main">
    <article class="glass-card legal-card">
      ${body}
      <div style="margin-top: 24px;">
        <a href="/" class="btn-secondary">← Back to Builder</a>
      </div>
    </article>
  </main>
</body>
</html>`;
}

export function renderAdminReportsPage({ appName }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Admin Moderation Queue — ${escapeHtml(appName)}</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">${escapeHtml(appName)} Admin</span>
    </span>
    <span class="badge-pill">Moderation Queue</span>
  </header>
  <main class="legal-main">
    <section class="glass-card legal-card">
      <h1>Reported Wishes</h1>
      <div class="admin-auth-row">
        <input id="adminSecretInput" type="password" class="input-field" placeholder="Enter ADMIN_SECRET" />
        <button id="loadReportsBtn" class="btn-primary" type="button">Load Queue</button>
      </div>
      <div id="reportsList" class="reports-list"></div>
    </section>
  </main>
  <script>
    const listEl = document.getElementById('reportsList');
    const secretEl = document.getElementById('adminSecretInput');
    const loadBtn = document.getElementById('loadReportsBtn');

    async function loadReports() {
      const secret = secretEl.value.trim();
      if (!secret) return;
      listEl.innerHTML = '<p class="muted-text">Loading...</p>';
      const res = await fetch('/api/admin/reports', {
        headers: { Authorization: 'Bearer ' + secret }
      });
      if (!res.ok) {
        listEl.innerHTML = '<p class="error-text">Unauthorized or failed to load.</p>';
        return;
      }
      const data = await res.json();
      if (!data.reports.length) {
        listEl.innerHTML = '<p class="muted-text">No pending reports 🎉</p>';
        return;
      }
      listEl.innerHTML = '';
      for (const r of data.reports) {
        const card = document.createElement('div');
        card.className = 'report-item glass-subtle';
        card.innerHTML = \`
          <div>
            <strong>Wish: \${r.wish_id}</strong> (\${r.wish_status || 'missing'})<br/>
            <span>Recipient: \${r.recipient_name || '-'}</span><br/>
            <span class="muted-text">Reason: \${r.reason || 'No reason provided'}</span>
          </div>
          <div class="modal-actions">
            <button class="btn-secondary" data-act="unhide" data-id="\${r.id}">Unhide (Live)</button>
            <button class="btn-danger" data-act="purge" data-id="\${r.id}">Permanent Purge</button>
          </div>
        \`;
        listEl.appendChild(card);
      }
    }

    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const secret = secretEl.value.trim();
      const res = await fetch('/api/admin/reports/' + btn.dataset.id + '/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + secret
        },
        body: JSON.stringify({ action: btn.dataset.act })
      });
      if (res.ok) loadReports();
    });

    loadBtn.addEventListener('click', loadReports);
  </script>
</body>
</html>`;
}

// Home page
export function renderHomePage({ appName, baseUrl, communityUrl }) {
  const safeAppName = escapeHtml(appName);
  const safeCommunityUrl = communityUrl || '';
  const baseNoProto = stripProtocol(baseUrl);
  const displayHost = stripTrailingSlash(baseNoProto);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>WishLink — Free Digital Birthday Surprise Links</title>
  <meta name="description" content="Create a free, private digital birthday surprise with photos, music, and a candle to blow out. No login required." />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">WishLink</span>
    </a>
    <span class="badge-pill">Free • No Login</span>
  </header>

  <main class="home-main">
    <section class="hero-intro">
      <h1>Send a birthday surprise they'll actually screen-record ✨</h1>
      <p class="muted-text">Add one photo, pick a vibe &amp; soundtrack, and get a private link in seconds.</p>
    </section>

    <div class="home-features">
      <section class="home-feature">
        <h2>Ready in 30 Seconds</h2>
        <p>Add one photo, pick a vibe &amp; soundtrack, and get a private link in seconds.</p>
      </section>
      <section class="home-feature">
        <h2>No Login Required</h2>
        <p>Share instantly — no account, no password, just a private link.</p>
      </section>
      <section class="home-feature">
        <h2>Private &amp; Secure</h2>
        <p>Photos are EXIF/GPS stripped. WishLinks auto-expire after 3 days.</p>
      </section>
    </div>

    <div class="home-cta">
      <h2>Create Your WishLink</h2>
      <a href="/create" class="btn-primary btn-lg btn-full">Start Building →</a>
      <a href="/templates" class="btn-secondary btn-lg btn-full">Browse Templates →</a>
    </div>
  </main>

  <footer class="site-footer">
    <a href="/privacy">Privacy</a>
    <span>•</span>
    <a href="/terms">Terms</a>
    <span>•</span>
    <a href="/contact">Contact</a>
  </footer>

  <!-- Mobile Bottom Floating Dock -->
  <nav class="mobile-dock glass-subtle" aria-label="Main navigation">
    <button type="button" class="dock-btn active">WishLink</button>
    <button type="button" class="dock-btn">Templates</button>
    <button type="button" class="dock-btn">Create</button>
    <button type="button" class="dock-btn">Contact</button>
  </nav>

  <!-- Share Modal (minimal for home) -->
  <div id="shareModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
    <div class="modal-card glass-card">
      <div class="modal-header">
        <h2 id="shareTitle">Your WishLink is Ready! 🎉</h2>
        <button id="closeShareModalBtn" class="icon-btn" type="button" aria-label="Close">✕</button>
      </div>
      <p class="muted-text">Send this private link to your birthday person:</p>
      <div class="share-link-row">
        <input id="shareUrlInput" type="text" class="input-field" readonly />
        <button id="copyLinkBtn" class="btn-primary" type="button">Copy</button>
      </div>
      <a id="previewWishLink" href="#" target="_blank" class="btn-secondary btn-full">Preview Surprise Page ↗</a>
      <div class="delete-wish-row">
        <button id="deleteWishBtn" class="text-btn-danger" type="button">Delete this wish</button>
      </div>
    </div>
  </div>

  <script src="/app.js" defer></script>
</body>
</html>`;
}

// Templates page
export function renderTemplatesPage({ templates, sounds = [], hasImageStorage = true, baseUrl }) {
  const baseNoProto = stripProtocol(baseUrl);
  const displayHost = stripTrailingSlash(baseNoProto);
  const soundById = new Map(sounds.map((sound) => [sound.id, sound]));
  const cards = templates.map((template) => {
    const layoutKey = normalizeLayoutKey(template.card_style) || 'polaroid';
    const layout = TEMPLATE_LAYOUTS[layoutKey];
    const vibe = VIBES[layout.vibe] || VIBES.polaroid;
    const sound = soundById.get(template.audio_id);
    const audioPath = sound && hasImageStorage && !String(sound.r2_key || '').startsWith('wishes/sounds/')
      ? `/api/assets/audio/${encodeURIComponent(sound.id)}`
      : vibe.audioPath;
    const previewPath = !hasImageStorage
      ? layout.previewAsset
      : String(template.og_image_key || layout.previewAsset).startsWith('/')
        ? template.og_image_key || layout.previewAsset
      : `/api/assets/og/${encodeURIComponent(template.id)}`;
    const chooseUrl = `/create?template=${encodeURIComponent(template.id)}&vibe=${encodeURIComponent(layout.vibe)}`;
    return `<article class="template-card" data-template-id="${escapeHtml(template.id)}" data-layout="${escapeHtml(layoutKey)}">
      <a class="template-card-link" href="${chooseUrl}" aria-label="Use ${escapeHtml(template.label)} layout">
        <div class="template-art"><img src="${escapeHtml(previewPath)}" alt="${escapeHtml(template.label)} preview" loading="lazy" /></div>
      </a>
      <div class="template-info"><strong>${escapeHtml(template.label)}</strong><span class="muted-text">${escapeHtml(layout.label)} / ${escapeHtml(vibe.musicLabel)}</span></div>
      <button type="button" class="preview-audio-btn" data-audio="${escapeHtml(audioPath)}" aria-label="Preview ${escapeHtml(vibe.musicLabel)}">&#9654;</button>
      <p class="template-desc">${escapeHtml(layout.description)}</p>
      <a class="btn-primary btn-full template-choose" href="${chooseUrl}">Use this layout</a>
    </article>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>WishLink - Browse Templates</title>
  <meta name="description" content="Browse interactive birthday wish layouts" />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand"><span class="brand-dot"></span><span class="brand-name">WishLink</span></a>
    <span class="badge-pill">Free / No Login</span>
  </header>
  <main class="templates-main">
    <section class="templates-intro"><h1>Choose a WishLink layout</h1><p>Pick the way your surprise opens. Your photos, note and soundtrack stay yours.</p></section>
    <div class="templates-grid">${cards || '<p>No layouts are available right now.</p>'}</div>
  </main>
  <footer class="site-footer"><a href="/privacy">Privacy</a><span>/</span><a href="/terms">Terms</a><span>/</span><a href="/contact">Contact</a><span class="recording-hint">${escapeHtml(displayHost)}</span></footer>
  <nav class="mobile-dock glass-subtle" aria-label="Template navigation"><a class="dock-btn" href="/">Home</a><a class="dock-btn" href="/create">Create</a></nav>
  <script>
    document.querySelectorAll('.preview-audio-btn').forEach((button) => button.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation();
      const current = document.querySelector('audio[data-preview="1"]');
      if (current) { current.pause(); current.remove(); if (button.dataset.playing) { delete button.dataset.playing; return; } }
      document.querySelectorAll('.preview-audio-btn').forEach((item) => delete item.dataset.playing);
      const audio = new Audio(button.dataset.audio); audio.dataset.preview = '1'; audio.loop = true; audio.play().catch(() => {}); button.dataset.playing = '1';
    }));
  </script>
</body>
</html>`;
}

// Create page
export function renderCreatePage({ vibe, layoutKey = 'polaroid', templateId = '', templateLabel = '', baseUrl, appName }) {
  const safeVibe = vibe || 'polaroid';
  const baseNoProto = stripProtocol(baseUrl);
  const displayHost = stripTrailingSlash(baseNoProto);

  // Map vibe to default audio
  const vibeAudioMap = {
    polaroid: '/audio/polaroid-lofi.wav',
    y2k: '/audio/y2k-hyperpop.wav',
    neon: '/audio/neon-synthwave.wav',
    cinema: '/audio/cinema-piano.wav',
  };

  const defaultAudio = vibeAudioMap[safeVibe] || '/audio/polaroid-lofi.wav';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>WishLink — Create a Birthday Wish</title>
  <meta name="description" content="Create a free, private digital birthday surprise with photos, music, and a candle to blow out. No login required." />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">WishLink</span>
    </a>
    <span class="badge-pill">Free • No Login</span>
  </header>

  <main class="builder-main" data-layout="${escapeHtml(layoutKey)}">
    <input id="layoutKey" type="hidden" value="${escapeHtml(layoutKey)}" />
    <input id="templateId" type="hidden" value="${escapeHtml(templateId)}" />
    <p class="selected-layout-note">Layout: <strong>${escapeHtml(templateLabel || TEMPLATE_LAYOUTS[layoutKey]?.label || 'Romantic Polaroid')}</strong> · <a href="/templates">Change</a></p>
    <form id="wishBuilderForm" class="builder-card glass-card" novalidate>
      <!-- Step 1: Recipient -->
      <section class="builder-step" data-step="1">
        <div class="step-label">
          <span class="step-num">1</span>
          <h2>Who is it for?</h2>
        </div>

        <label class="field-label" for="recipientName">Recipient's Name</label>
        <div class="input-wrap">
          <input
            id="recipientName"
            name="recipientName"
            type="text"
            class="input-field"
            maxlength="40"
            placeholder="e.g. Maya, Alex, Bestie..."
            required
          />
          <span id="nameCounter" class="char-counter">0/40</span>
        </div>

        <label class="field-label" for="senderName">Your name (optional)</label>
        <input id="senderName" name="senderName" type="text" class="input-field" maxlength="40" placeholder="Who is sending this?" />

        <label class="field-label">Relationship</label>
        <div id="relationChips" class="chip-grid" role="radiogroup" aria-label="Relationship">
          <button type="button" class="chip active" data-relation="bf_gf">BF / GF</button>
          <button type="button" class="chip" data-relation="bestie">Bestie</button>
          <button type="button" class="chip" data-relation="friend">Friend</button>
          <button type="button" class="chip" data-relation="fam">Fam</button>
          <button type="button" class="chip" data-relation="meme">Meme</button>
        </div>
      </section>

      <!-- Step 2: Photos -->
      <section class="builder-step" data-step="2">
        <div class="step-label">
          <span class="step-num">2</span>
          <h2>Add a Photo <span class="muted-text">(1 max, 5 MB)</span></h2>
        </div>
        <p class="helper-text">Auto-compressed & EXIF/GPS stripped in your browser before upload.</p>
        <label class="field-label" for="externalPhotoUrl">External image URL (optional fallback)</label>
        <input id="externalPhotoUrl" class="input-field" type="url" inputmode="url" maxlength="2048" placeholder="https://example.com/birthday-photo.jpg" />
        <p class="helper-text">Use an HTTPS image URL if R2 uploads are unavailable. Anyone with the wish link can view it.</p>

        <div id="photoGrid" class="photo-grid">
          <label id="photoAddTile" class="photo-add-tile" for="photoInput">
            <span class="plus-icon">+</span>
            <span>Add Photos</span>
            <input id="photoInput" type="file" accept="image/jpeg,image/webp" hidden />
          </label>
        </div>
        <p id="photoStatus" class="helper-text"></p>
      </section>

      <!-- Step 3: Vibe & Music -->
      <section class="builder-step" data-step="3">
        <div class="step-label">
          <span class="step-num">3</span>
          <h2>Pick a Vibe &amp; Music</h2>
        </div>

        <div id="vibeGrid" class="vibe-grid" role="radiogroup" aria-label="Vibe and Music">
          <div class="vibe-card active" data-vibe="polaroid" tabindex="0" role="radio" aria-checked="true">
            <div class="vibe-info">
              <strong>Romantic Polaroid</strong>
              <span class="muted-text">🎵 Lofi</span>
            </div>
            <button type="button" class="preview-audio-btn" data-audio="/audio/polaroid-lofi.wav" aria-label="Preview Lofi">▶</button>
          </div>
          <div class="vibe-card" data-vibe="y2k" tabindex="0" role="radio" aria-checked="false">
            <div class="vibe-info">
              <strong>Retro Y2K Scrapbook</strong>
              <span class="muted-text">🎵 Hyperpop</span>
            </div>
            <button type="button" class="preview-audio-btn" data-audio="/audio/y2k-hyperpop.wav" aria-label="Preview Hyperpop">▶</button>
          </div>
          <div class="vibe-card" data-vibe="neon" tabindex="0" role="radio" aria-checked="false">
            <div class="vibe-info">
              <strong>Midnight Neon</strong>
              <span class="muted-text">🎵 Synthwave</span>
            </div>
            <button type="button" class="preview-audio-btn" data-audio="/audio/neon-synthwave.wav" aria-label="Preview Synthwave">▶</button>
          </div>
          <div class="vibe-card" data-vibe="cinema" tabindex="0" role="radio" aria-checked="false">
            <div class="vibe-info">
              <strong>Cinema Story</strong>
              <span class="muted-text">🎵 Soft Piano</span>
            </div>
            <button type="button" class="preview-audio-btn" data-audio="/audio/cinema-piano.wav" aria-label="Preview Soft Piano">▶</button>
          </div>
        </div>
      </section>

      <!-- Step 4: Note & Generate -->
      <section class="builder-step" data-step="4">
        <div class="step-label">
          <span class="step-num">4</span>
          <h2>Write a Birthday Note</h2>
        </div>

        <div class="input-wrap">
          <textarea
            id="wishMessage"
            name="message"
            class="input-field"
            rows="4"
            maxlength="500"
            placeholder="Write something sweet, funny, or unforgettable..."
          ></textarea>
          <span id="msgCounter" class="char-counter">0/500</span>
        </div>

        ${layoutKey === 'reasons-envelope' ? `<fieldset class="reasons-builder">
          <legend>Six little reasons (optional)</legend>
          <p class="helper-text">These appear as cards inside the envelope. Leave any blank for a sweet default.</p>
          <div class="reasons-input-grid">${Array.from({ length: 6 }, (_, i) => `<label><span>Reason ${i + 1}</span><input class="input-field reason-input" maxlength="120" placeholder="${['You always make me laugh', 'Your kind heart', 'The memories we make', 'You make every day brighter', 'You are wonderfully you', 'There is so much more'][i]}" /></label>`).join('')}</div>
        </fieldset>` : ''}

        <label class="consent-row">
          <input id="rightsCheckbox" type="checkbox" required />
          <span>I confirm I have permission to share these photos and agree to the <a href="/terms" target="_blank">Terms</a> &amp; <a href="/privacy" target="_blank">Privacy Policy</a>.</span>
        </label>

        <div id="turnstileMount" class="turnstile-mount"></div>

        <p id="formError" class="error-text hidden" role="alert"></p>

        <button id="generateBtn" type="submit" class="btn-primary btn-lg btn-full">
          ✨ Generate Surprise Wish Link
        </button>
        <p class="privacy-caption">Only people with the link can see it • Deleted after 3 days</p>
      </section>
    </form>
  </main>

  <!-- Mobile Bottom Floating Dock -->
  <nav class="mobile-dock glass-subtle" aria-label="Builder steps">
    <button type="button" class="dock-btn active" data-jump="1">1. Who</button>
    <button type="button" class="dock-btn" data-jump="2">2. Photos</button>
    <button type="button" class="dock-btn" data-jump="3">3. Vibe</button>
    <button type="button" class="dock-btn" data-jump="4">4. Create</button>
  </nav>

  <!-- Share Modal -->
  <div id="shareModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
    <div class="modal-card glass-card">
      <div class="modal-header">
        <h2 id="shareTitle">Your WishLink is Ready! 🎉</h2>
        <button id="closeShareModalBtn" class="icon-btn" type="button" aria-label="Close">✕</button>
      </div>
      <p class="muted-text">Send this private link to your birthday person:</p>
      <div class="share-link-row">
        <input id="shareUrlInput" type="text" class="input-field" readonly />
        <button id="copyLinkBtn" class="btn-primary" type="button">Copy</button>
      </div>

      <div class="share-actions-grid">
        <button id="nativeShareBtn" class="btn-secondary hidden" type="button">Share…</button>
        <a id="whatsappShareBtn" class="btn-whatsapp" href="#" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>

      <a id="previewWishLink" href="#" target="_blank" class="btn-secondary btn-full">Preview Surprise Page ↗</a>

      <a id="shareCommunityBtn" href="https://discord.gg/wishlink" target="_blank" rel="noopener noreferrer" class="community-card glass-subtle">
        <span>🎮 Want early access to our upcoming game &amp; new templates?</span>
        <strong>Join the community →</strong>
      </a>

      <div class="delete-wish-row">
        <button id="deleteWishBtn" class="text-btn-danger" type="button">Delete this wish</button>
      </div>
    </div>
  </div>

  <script src="/app.js" defer></script>

  <script>
    // Preselect the vibe based on ?vibe= query parameter
    document.addEventListener('DOMContentLoaded', () => {
      const urlParams = new URLSearchParams(window.location.search);
      const selectedVibe = urlParams.get('vibe') || 'polaroid';
      document.querySelectorAll('#vibeGrid .vibe-card').forEach((card) => {
        if (card.dataset.vibe === selectedVibe) {
          document.querySelectorAll('#vibeGrid .vibe-card').forEach((c) => {
            c.classList.remove('active');
            c.setAttribute('aria-checked', 'false');
          });
          card.classList.add('active');
          card.setAttribute('aria-checked', 'true');
        }
      });
    });
  </script>
</body>
</html>`;
}

// Contact page
export function renderContactPage({ contactEmail, appName }) {
  const safeEmail = escapeHtml(contactEmail || 'hello@wishlink.app');
  const safeAppName = escapeHtml(appName || 'WishLink');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Contact Us — ${safeAppName}</title>
  <meta name="description" content="Contact the WishLink team about abuse reports, photo takedowns, or general inquiries." />
  <meta name="theme-color" content="#0d0e14" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="top-header glass-subtle">
    <a href="/" class="brand">
      <span class="brand-dot"></span>
      <span class="brand-name">${safeAppName}</span>
    </a>
    <span class="badge-pill">Free • No Login</span>
  </header>

  <main class="contact-main">
    <section class="contact-card glass-card">
      <h2>Contact WishLink</h2>

      <div class="contact-method">
        <h3>Email</h3>
        <a href="mailto:${safeEmail}" class="contact-email">${safeEmail}</a>
        <p class="muted-text">Send us your questions, feedback, or abuse reports.</p>
      </div>

      <div class="contact-method">
        <h3>Abuse &amp; Photo Takedown</h3>
        <p>If you need to report a WishLink containing non-consensual imagery, illegal content, or photos you do not have permission to share, please email <strong>${safeEmail}</strong> with a description of the content and the wish link URL. We will review and remove content within 48 hours.</p>
      </div>

      <div class="contact-method">
        <h3>General Inquiries</h3>
        <p>For partnership opportunities, media questions, or platform feedback, please email <strong>${safeEmail}</strong>.</p>
      </div>

      <form id="inquiryForm" class="inquiry-form" novalidate>
        <div class="input-wrap">
          <input
            type="text"
            name="name"
            class="input-field"
            placeholder="Your Name"
            maxlength="100"
            required
          />
          <span class="char-counter">0/100</span>
        </div>

        <div class="input-wrap">
          <input
            type="email"
            name="email"
            class="input-field"
            placeholder="your@email.example"
            maxlength="100"
            required
          />
        </div>

        <div class="input-wrap">
          <textarea
            name="message"
            class="input-field"
            rows="5"
            maxlength="500"
            placeholder="Your message..."
            required
          ></textarea>
          <span class="char-counter">0/500</span>
        </div>

        <button type="submit" class="btn-primary btn-lg btn-full">Send Inquiry</button>
      </form>
    </section>
  </main>

  <footer class="site-footer">
    <a href="/privacy">Privacy</a>
    <span>•</span>
    <a href="/terms">Terms</a>
    <span>•</span>
    <a href="/contact">Contact</a>
  </footer>

  <!-- Mobile Bottom Floating Dock -->
  <nav class="mobile-dock glass-subtle" aria-label="Navigation">
    <button type="button" class="dock-btn active">Home</button>
    <button type="button" class="dock-btn">Templates</button>
    <button type="button" class="dock-btn">Create</button>
    <button type="button" class="dock-btn">Contact</button>
  </nav>

  <script src="/app.js" defer></script>
</body>
</html>`;
}
