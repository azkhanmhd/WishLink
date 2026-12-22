export const MAX_RECIPIENT_LENGTH = 40;
export const MAX_MESSAGE_LENGTH = 500;
export const MAX_PHOTOS = 1;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB hard server limit
export const DRAFT_TTL_SECONDS = 3600; // 1 hour
export const LIVE_TTL_SECONDS = 3 * 24 * 3600; // 3 days maximum
export const CLEANUP_BATCH_SIZE = 50;
export const DEFAULT_STORAGE_CAP_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB
export const DEFAULT_DAILY_WISH_LIMIT = 1000;
export const DEFAULT_DAILY_REPORT_LIMIT = 5;

export const RELATIONS = {
  bf_gf: { id: 'bf_gf', label: 'BF / GF' },
  bestie: { id: 'bestie', label: 'Bestie' },
  friend: { id: 'friend', label: 'Friend' },
  fam: { id: 'fam', label: 'Fam' },
  meme: { id: 'meme', label: 'Meme' },
};

export const VIBES = {
  polaroid: {
    id: 'polaroid',
    label: 'Romantic Polaroid',
    musicLabel: 'Lofi',
    audioPath: '/audio/polaroid-lofi.wav',
    ogImage: '/og/polaroid.svg',
    accent: '#ff6b9d',
    description: 'Warm nostalgic polaroids & chill lofi beats',
  },
  y2k: {
    id: 'y2k',
    label: 'Retro Y2K Scrapbook',
    musicLabel: 'Hyperpop',
    audioPath: '/audio/y2k-hyperpop.wav',
    ogImage: '/og/y2k.svg',
    accent: '#c084fc',
    description: 'Y2K stickers, glossy frames & upbeat hyperpop',
  },
  neon: {
    id: 'neon',
    label: 'Midnight Neon',
    musicLabel: 'Synthwave',
    audioPath: '/audio/neon-synthwave.wav',
    ogImage: '/og/neon.svg',
    accent: '#fb7185',
    description: 'Electric night glow & retro synthwave',
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema Story',
    musicLabel: 'Soft Piano',
    audioPath: '/audio/cinema-piano.wav',
    ogImage: '/og/cinema.svg',
    accent: '#fb923c',
    description: 'Widescreen memories & gentle cinema piano',
  },
};
