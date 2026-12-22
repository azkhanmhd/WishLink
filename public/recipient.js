const body = document.body;
const wishId = body.dataset.wishId;

const unwrapStage = document.getElementById('unwrapStage');
const cakeStage = document.getElementById('cakeStage');
const storyStage = document.getElementById('storyStage');

const unwrapBtn = document.getElementById('unwrapBtn');
const muteBtn = document.getElementById('muteBtn');
const cakeBtn = document.getElementById('cakeBtn');
const candleFlame = document.getElementById('candleFlame');
const cakeStatus = document.getElementById('cakeStatus');

const slideImage = document.getElementById('slideImage');
const slideshowFrame = document.getElementById('slideshowFrame');
const slideCounter = document.getElementById('slideCounter');
const slideDots = document.getElementById('slideDots');
const prevSlideBtn = document.getElementById('prevSlideBtn');
const nextSlideBtn = document.getElementById('nextSlideBtn');
const wishMessageEl = document.getElementById('wishMessage');

const createOwnBtn = document.getElementById('createOwnBtn');
const communityJoinBtn = document.getElementById('communityJoinBtn');
const reportBtn = document.getElementById('reportBtn');
const reportModal = document.getElementById('reportModal');
const reportReason = document.getElementById('reportReason');
const cancelReportBtn = document.getElementById('cancelReportBtn');
const confirmReportBtn = document.getElementById('confirmReportBtn');
const confettiCanvas = document.getElementById('confettiCanvas');

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let wishData = null;
let audioEl = null;
let isMuted = false;
let currentSlide = 0;
let slideTimer = null;

function trackMetric(eventName) {
  fetch('/api/metrics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: eventName }),
    keepalive: true,
  }).catch(() => {});
}

// Start audio inside user tap so mobile browsers allow playback
unwrapBtn.addEventListener('click', async () => {
  unwrapBtn.disabled = true;
  unwrapBtn.textContent = 'Opening...';

  try {
    // Public slugs intentionally contain one slash, so preserve it in the route.
    const res = await fetch(`/api/wishes/${wishId}?open=1`);
    if (!res.ok) {
      window.location.reload();
      return;
    }
    wishData = await res.json();

    if (wishData.audioPath) {
      audioEl = new Audio(wishData.audioPath);
      audioEl.loop = true;
      audioEl.muted = isMuted;
      audioEl.play().catch(() => {});
      muteBtn.classList.remove('hidden');
    }

    unwrapStage.classList.add('hidden');
    cakeStage.classList.remove('hidden');
  } catch {
    unwrapBtn.disabled = false;
    unwrapBtn.textContent = 'Tap again to Open 🎁';
  }
});

muteBtn.addEventListener('click', () => {
  isMuted = !isMuted;
  if (audioEl) audioEl.muted = isMuted;
  muteBtn.textContent = isMuted ? '🔇' : '🔊';
});

function launchConfetti(templateConfetti = []) {
  if (prefersReducedMotion) return;
  const ctx = confettiCanvas.getContext('2d');
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;

  const palette = { heart: '#fb7185', sparkle: '#fbbf24', polaroid: '#ff6b9d', y2k: '#c084fc', neon: '#38bdf8', cinema: '#fb923c' };
  const configuredColors = Array.isArray(templateConfetti)
    ? templateConfetti.map((value) => /^#[0-9a-f]{6}$/i.test(value) ? value : palette[value]).filter(Boolean)
    : [];
  const colors = configuredColors.length ? configuredColors : ['#ff4d8d', '#a855f7', '#fb923c', '#38bdf8', '#fde047'];
  const pieces = Array.from({ length: 85 }, () => ({
    x: confettiCanvas.width / 2,
    y: confettiCanvas.height * 0.45,
    vx: (Math.random() - 0.5) * 12,
    vy: (Math.random() - 0.85) * 14,
    size: 5 + Math.random() * 6,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 0,
  }));

  let frame = 0;
  function tick() {
    frame++;
    ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.35;
      p.life++;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size * 0.7);
    }
    if (frame < 95) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }
  requestAnimationFrame(tick);
}

cakeBtn.addEventListener('click', () => {
  cakeBtn.disabled = true;
  candleFlame.classList.add('out');
  cakeStatus.textContent = '🎉 Happy Birthday!!';
  launchConfetti(wishData?.confetti);

  setTimeout(() => {
    cakeStage.classList.add('hidden');
    renderStory();
    storyStage.classList.remove('hidden');
  }, 1100);
});

function renderStory() {
  if (!wishData) return;

  if (wishData.message) {
    wishMessageEl.textContent = wishData.message;
    wishMessageEl.classList.remove('hidden');
  }

  if (wishData.layoutKey === 'reasons-envelope') {
    const note = document.getElementById('envelopeNote');
    const reveal = document.getElementById('reasonsRevealBtn');
    const grid = document.getElementById('reasonsGrid');
    if (note) note.textContent = wishData.message || `Happy birthday, ${wishData.recipientName}! I hope today reminds you how loved you are.`;
    if (reveal && grid) {
      const defaults = ['You always make me laugh', 'Your kind heart', 'The memories we make', 'You make every day brighter', 'You are wonderfully you', 'There is so much more to love'];
      const reasons = Array.from({ length: 6 }, (_, index) => wishData.reasons?.[index] || defaults[index]);
      grid.replaceChildren(...reasons.map((reason, index) => {
        const card = document.createElement('article');
        card.className = 'reason-card';
        const number = document.createElement('span'); number.className = 'reason-number'; number.textContent = String(index + 1).padStart(2, '0');
        const text = document.createElement('p'); text.textContent = reason;
        card.append(number, text);
        return card;
      }));
      reveal.addEventListener('click', () => {
        reveal.classList.add('hidden');
        grid.classList.remove('hidden');
        launchConfetti(wishData.confetti);
      }, { once: true });
    }
  }

  const photos = wishData.photos || [];
  if (photos.length === 0) {
    slideshowFrame.classList.add('hidden');
    slideDots.classList.add('hidden');
    slideCounter.textContent = 'Birthday Note';
    return;
  }

  if (photos.length === 1) {
    prevSlideBtn.classList.add('hidden');
    nextSlideBtn.classList.add('hidden');
  }

  slideDots.innerHTML = photos
    .map((_, idx) => `<span class="slide-dot ${idx === 0 ? 'active' : ''}"></span>`)
    .join('');

  showSlide(0);

  if (photos.length > 1 && !prefersReducedMotion) {
    slideTimer = setInterval(() => {
      showSlide((currentSlide + 1) % photos.length);
    }, 4000);
  }
}

function showSlide(index) {
  const photos = wishData.photos || [];
  if (!photos.length) return;
  currentSlide = (index + photos.length) % photos.length;
  slideImage.onerror = () => {
    if (wishData.fallbackPhotoUrl && slideImage.src !== wishData.fallbackPhotoUrl) {
      slideImage.onerror = null;
      slideImage.src = wishData.fallbackPhotoUrl;
    }
  };
  slideImage.src = photos[currentSlide];
  slideCounter.textContent = `${currentSlide + 1} / ${photos.length}`;
  Array.from(slideDots.children).forEach((dot, idx) => {
    dot.classList.toggle('active', idx === currentSlide);
  });
}

prevSlideBtn.addEventListener('click', () => {
  clearInterval(slideTimer);
  showSlide(currentSlide - 1);
});

nextSlideBtn.addEventListener('click', () => {
  clearInterval(slideTimer);
  showSlide(currentSlide + 1);
});

createOwnBtn.addEventListener('click', () => trackMetric('create_own_taps'));
communityJoinBtn.addEventListener('click', () => trackMetric('community_joins'));

// Report modal
reportBtn.addEventListener('click', () => {
  reportModal.classList.remove('hidden');
});

cancelReportBtn.addEventListener('click', () => {
  reportModal.classList.add('hidden');
});

confirmReportBtn.addEventListener('click', async () => {
  confirmReportBtn.disabled = true;
  confirmReportBtn.textContent = 'Submitting...';
  try {
    const res = await fetch(`/api/wishes/${wishId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reportReason.value.trim() }),
    });
    if (res.ok) {
      reportModal.classList.add('hidden');
      window.location.reload();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'Could not submit report.');
      confirmReportBtn.disabled = false;
      confirmReportBtn.textContent = 'Submit Report';
    }
  } catch {
    confirmReportBtn.disabled = false;
    confirmReportBtn.textContent = 'Submit Report';
  }
});
