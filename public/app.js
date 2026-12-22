if (document.getElementById('wishBuilderForm')) {
const MAX_PHOTOS = 1;
const TARGET_PHOTO_BYTES = 4.5 * 1024 * 1024;
const HARD_MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_EDGE_PX = 1080;

const state = {
  relation: 'bf_gf',
  vibe: 'polaroid',
  layoutKey: document.getElementById('layoutKey')?.value || 'polaroid',
  templateId: document.getElementById('templateId')?.value || '',
  photos: [], // { id, blob, mimeType, previewUrl, bytes }
  turnstileToken: 'test-turnstile-token',
  turnstileWidgetId: null,
  config: null,
  previewAudio: null,
  previewBtn: null,
  currentWish: null, // { id, ownerToken, url }
};

const form = document.getElementById('wishBuilderForm');
const nameInput = document.getElementById('recipientName');
const nameCounter = document.getElementById('nameCounter');
const msgInput = document.getElementById('wishMessage');
const msgCounter = document.getElementById('msgCounter');
const photoInput = document.getElementById('photoInput');
const photoGrid = document.getElementById('photoGrid');
const photoAddTile = document.getElementById('photoAddTile');
const photoStatus = document.getElementById('photoStatus');
const formError = document.getElementById('formError');
const generateBtn = document.getElementById('generateBtn');
const rightsCheckbox = document.getElementById('rightsCheckbox');

const shareModal = document.getElementById('shareModal');
const shareUrlInput = document.getElementById('shareUrlInput');
const copyLinkBtn = document.getElementById('copyLinkBtn');
const nativeShareBtn = document.getElementById('nativeShareBtn');
const whatsappShareBtn = document.getElementById('whatsappShareBtn');
const previewWishLink = document.getElementById('previewWishLink');
const shareCommunityBtn = document.getElementById('shareCommunityBtn');
const deleteWishBtn = document.getElementById('deleteWishBtn');
const closeShareModalBtn = document.getElementById('closeShareModalBtn');

function showError(msg) {
  formError.textContent = msg;
  formError.classList.remove('hidden');
}

function clearError() {
  formError.textContent = '';
  formError.classList.add('hidden');
}

// Character counters
nameInput.addEventListener('input', () => {
  nameCounter.textContent = `${nameInput.value.length}/40`;
});

msgInput.addEventListener('input', () => {
  msgCounter.textContent = `${msgInput.value.length}/500`;
});

// Relationship chips
document.getElementById('relationChips').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  document.querySelectorAll('#relationChips .chip').forEach((c) => c.classList.remove('active'));
  btn.classList.add('active');
  state.relation = btn.dataset.relation;
});

// Vibe selection + audio preview
function stopPreviewAudio() {
  if (state.previewAudio) {
    state.previewAudio.pause();
    state.previewAudio.currentTime = 0;
    state.previewAudio = null;
  }
  if (state.previewBtn) {
    state.previewBtn.textContent = '▶';
    state.previewBtn = null;
  }
}

document.getElementById('vibeGrid').addEventListener('click', (e) => {
  const audioBtn = e.target.closest('.preview-audio-btn');
  if (audioBtn) {
    e.stopPropagation();
    const src = audioBtn.dataset.audio;
    if (state.previewBtn === audioBtn) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const audio = new Audio(src);
    audio.loop = true;
    audio.play().catch(() => {});
    audioBtn.textContent = '❚❚';
    state.previewAudio = audio;
    state.previewBtn = audioBtn;
    return;
  }

  const card = e.target.closest('.vibe-card');
  if (!card) return;
  document.querySelectorAll('#vibeGrid .vibe-card').forEach((c) => {
    c.classList.remove('active');
    c.setAttribute('aria-checked', 'false');
  });
  card.classList.add('active');
  card.setAttribute('aria-checked', 'true');
  state.vibe = card.dataset.vibe;
});

// Mobile bottom dock jump
document.querySelectorAll('.dock-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const stepEl = document.querySelector(`.builder-step[data-step="${btn.dataset.jump}"]`);
    if (stepEl) stepEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

// Image resize & WebP/JPEG compression (strips EXIF/GPS via canvas)
function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

async function compressPhoto(file) {
  const img = await loadImageFromFile(file);
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  // Try WebP first; fall back to JPEG if Safari returns non-WebP
  let mimeType = 'image/webp';
  let probe = await canvasToBlob(canvas, 'image/webp', 0.82);
  if (!probe || probe.type !== 'image/webp') {
    mimeType = 'image/jpeg';
    probe = await canvasToBlob(canvas, 'image/jpeg', 0.82);
  }

  let bestBlob = probe;
  let quality = 0.82;
  while (bestBlob && bestBlob.size > TARGET_PHOTO_BYTES && quality > 0.35) {
    quality -= 0.1;
    const nextBlob = await canvasToBlob(canvas, mimeType, quality);
    if (nextBlob) bestBlob = nextBlob;
  }

  // If still above 5 MB, downscale dimensions slightly
  if (bestBlob && bestBlob.size > HARD_MAX_PHOTO_BYTES) {
    const downCanvas = document.createElement('canvas');
    downCanvas.width = Math.round(width * 0.75);
    downCanvas.height = Math.round(height * 0.75);
    downCanvas.getContext('2d').drawImage(canvas, 0, 0, downCanvas.width, downCanvas.height);
    const smaller = await canvasToBlob(downCanvas, mimeType, 0.72);
    if (smaller) bestBlob = smaller;
  }

  if (!bestBlob || !['image/webp', 'image/jpeg'].includes(bestBlob.type) || bestBlob.size > HARD_MAX_PHOTO_BYTES) {
    throw new Error('Photo must be 5 MB or smaller.');
  }

  // Use the encoder's actual result type; uploads only accept WebP or JPEG.
  mimeType = bestBlob.type;

  return {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    blob: bestBlob,
    mimeType: bestBlob.type || mimeType,
    bytes: bestBlob.size,
    previewUrl: URL.createObjectURL(bestBlob),
  };
}

function renderPhotos() {
  photoGrid.querySelectorAll('.photo-thumb').forEach((el) => el.remove());

  for (const photo of state.photos) {
    const tile = document.createElement('div');
    tile.className = 'photo-thumb';
    tile.innerHTML = `
      <img src="${photo.previewUrl}" alt="Selected birthday photo" />
      <button type="button" class="photo-remove-btn" data-id="${photo.id}" aria-label="Remove photo">×</button>
    `;
    photoGrid.insertBefore(tile, photoAddTile);
  }

  photoAddTile.classList.toggle('hidden', state.photos.length >= MAX_PHOTOS);
  const totalKb = Math.round(state.photos.reduce((acc, p) => acc + p.bytes, 0) / 1024);
  photoStatus.textContent =
    state.photos.length > 0
      ? `${state.photos.length}/${MAX_PHOTOS} photo ready (${totalKb} KB)`
      : '';
}

photoGrid.addEventListener('click', (e) => {
  const removeBtn = e.target.closest('.photo-remove-btn');
  if (!removeBtn) return;
  const id = removeBtn.dataset.id;
  const idx = state.photos.findIndex((p) => p.id === id);
  if (idx !== -1) {
    URL.revokeObjectURL(state.photos[idx].previewUrl);
    state.photos.splice(idx, 1);
    renderPhotos();
  }
});

photoInput.addEventListener('change', async () => {
  clearError();
  const files = Array.from(photoInput.files || []);
  photoInput.value = '';
  if (!files.length) return;

  const remaining = MAX_PHOTOS - state.photos.length;
  const toProcess = files.slice(0, remaining);
  photoStatus.textContent = 'Compressing photos...';

  for (const file of toProcess) {
    try {
      const compressed = await compressPhoto(file);
      state.photos.push(compressed);
    } catch (err) {
      showError(err.message || 'Failed to process one of the photos.');
    }
  }
  renderPhotos();
});

// Turnstile setup
async function initConfigAndTurnstile() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      state.config = await res.json();
      if (state.config.communityUrl) {
        shareCommunityBtn.href = state.config.communityUrl;
      }
      const siteKey = state.config.turnstileSiteKey;
      if (siteKey && siteKey !== '1x00000000000000000000AA') {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.onload = () => {
          if (window.turnstile) {
            state.turnstileWidgetId = window.turnstile.render('#turnstileMount', {
              sitekey: siteKey,
              theme: 'dark',
              callback: (token) => {
                state.turnstileToken = token;
              },
            });
          }
        };
        document.head.appendChild(script);
      }
    }
  } catch {
    // Keep defaults if offline
  }
}

// 3-Step Upload Sequence: Draft -> Photos -> Publish
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  stopPreviewAudio();

  const recipientName = nameInput.value.trim();
  const externalPhotoUrl = document.getElementById('externalPhotoUrl')?.value.trim() || '';
  if (!recipientName) {
    showError('Please enter the recipient’s name.');
    nameInput.focus();
    return;
  }
  if (!rightsCheckbox.checked) {
    showError('Please confirm you have permission to share these photos.');
    return;
  }
  if (state.config?.imageStorageAvailable === false && state.photos.length && !externalPhotoUrl) {
    showError('Photo storage is not configured. Add an HTTPS image URL or remove the selected photos.');
    return;
  }

  generateBtn.disabled = true;
  generateBtn.textContent = 'Creating your WishLink...';

  try {
    // 1. Create Draft
    const draftRes = await fetch('/api/wishes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientName,
        senderName: document.getElementById('senderName')?.value.trim() || '',
        relation: state.relation,
        vibe: state.vibe,
        layoutKey: state.layoutKey,
        templateId: state.templateId || undefined,
        reasons: Array.from(document.querySelectorAll('.reason-input')).map((input) => input.value.trim()),
        externalPhotoUrl,
        message: msgInput.value.trim(),
        turnstileToken: state.turnstileToken,
      }),
    });
    const draftData = await draftRes.json();
    if (!draftRes.ok) {
      throw new Error(draftData.error || 'Could not create wish draft.');
    }

    const { id, ownerToken } = draftData;
    localStorage.setItem(`wishlink_owner_${id}`, ownerToken);

    // 2. Upload each photo to R2 via Worker
    const photosToUpload = state.config?.imageStorageAvailable === false ? [] : state.photos;
    for (let i = 0; i < photosToUpload.length; i++) {
      generateBtn.textContent = `Uploading photo ${i + 1}/${photosToUpload.length}...`;
      const photo = photosToUpload[i];
      const upRes = await fetch(`/api/wishes/${id}/photos/${i}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': photo.mimeType,
        },
        body: photo.blob,
      });
      if (!upRes.ok) {
        const errData = await upRes.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to upload photo ${i + 1}.`);
      }
    }

    // 3. Publish (atomic storage cap check)
    generateBtn.textContent = 'Publishing WishLink...';
    const pubRes = await fetch(`/api/wishes/${id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const pubData = await pubRes.json();
    if (!pubRes.ok) {
      throw new Error(pubData.error || 'Could not publish wish.');
    }

    openShareModal({ id, ownerToken, url: pubData.url, recipientName });
  } catch (err) {
    showError(err.message || 'Something went wrong. Please try again.');
  } finally {
    generateBtn.disabled = false;
    generateBtn.textContent = '✨ Generate Surprise Wish Link';
    if (window.turnstile && state.turnstileWidgetId !== null) {
      window.turnstile.reset(state.turnstileWidgetId);
    }
  }
});

function openShareModal({ id, ownerToken, url, recipientName }) {
  state.currentWish = { id, ownerToken, url };
  shareUrlInput.value = url;
  previewWishLink.href = url;

  const shareText = `I made a birthday surprise for ${recipientName}! 🎁 Tap to unwrap: ${url}`;
  whatsappShareBtn.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  if (navigator.share) {
    nativeShareBtn.classList.remove('hidden');
  } else {
    nativeShareBtn.classList.add('hidden');
  }

  deleteWishBtn.disabled = false;
  deleteWishBtn.textContent = 'Delete this wish';
  shareModal.classList.remove('hidden');
}

copyLinkBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrlInput.value);
    copyLinkBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyLinkBtn.textContent = 'Copy';
    }, 1800);
  } catch {
    shareUrlInput.select();
  }
});

nativeShareBtn.addEventListener('click', async () => {
  if (!navigator.share || !state.currentWish) return;
  try {
    await navigator.share({
      title: 'Birthday Surprise 🎁',
      text: 'Tap to unwrap your birthday WishLink!',
      url: state.currentWish.url,
    });
  } catch {
    // User cancelled
  }
});

deleteWishBtn.addEventListener('click', async () => {
  if (!state.currentWish) return;
  const { id, ownerToken } = state.currentWish;
  deleteWishBtn.disabled = true;
  deleteWishBtn.textContent = 'Deleting...';
  try {
    const res = await fetch(`/api/wishes/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    if (res.ok) {
      localStorage.removeItem(`wishlink_owner_${id}`);
      deleteWishBtn.textContent = 'Deleted ✓';
      shareUrlInput.value = 'This WishLink has been deleted.';
    } else {
      deleteWishBtn.textContent = 'Delete failed';
      deleteWishBtn.disabled = false;
    }
  } catch {
    deleteWishBtn.textContent = 'Delete failed';
    deleteWishBtn.disabled = false;
  }
});

shareCommunityBtn.addEventListener('click', () => {
  fetch('/api/metrics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'community_joins' }),
    keepalive: true,
  }).catch(() => {});
});

closeShareModalBtn.addEventListener('click', () => {
  shareModal.classList.add('hidden');
});

initConfigAndTurnstile();
}
