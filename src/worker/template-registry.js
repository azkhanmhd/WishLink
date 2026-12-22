export const TEMPLATE_LAYOUTS = {
  'reasons-envelope': {
    key: 'reasons-envelope', label: 'Reasons Envelope', vibe: 'polaroid',
    previewAsset: '/og/reasons-envelope.svg', description: 'Open a personal note and reveal six reasons to smile.',
    renderer: 'reasons-envelope', dataKeys: ['recipientName', 'message', 'reasons', 'photos', 'audioPath', 'confetti'],
  },
  polaroid: {
    key: 'polaroid', label: 'Romantic Polaroid', vibe: 'polaroid',
    previewAsset: '/og/polaroid.svg', description: 'Warm nostalgic polaroids and chill lofi beats.',
    renderer: 'slideshow', dataKeys: ['recipientName', 'message', 'photos', 'audioPath', 'confetti'],
  },
  'y2k-scrapbook': {
    key: 'y2k-scrapbook', label: 'Retro Y2K Scrapbook', vibe: 'y2k',
    previewAsset: '/og/y2k.svg', description: 'Glossy frames, stickers and upbeat hyperpop.',
    renderer: 'slideshow', dataKeys: ['recipientName', 'message', 'photos', 'audioPath', 'confetti'],
  },
  'midnight-neon': {
    key: 'midnight-neon', label: 'Midnight Neon', vibe: 'neon',
    previewAsset: '/og/neon.svg', description: 'Electric night glow and retro synthwave.',
    renderer: 'slideshow', dataKeys: ['recipientName', 'message', 'photos', 'audioPath', 'confetti'],
  },
  'cinema-story': {
    key: 'cinema-story', label: 'Cinema Story', vibe: 'cinema',
    previewAsset: '/og/cinema.svg', description: 'Widescreen memories and gentle cinema piano.',
    renderer: 'slideshow', dataKeys: ['recipientName', 'message', 'photos', 'audioPath', 'confetti'],
  },
};

export const DEFAULT_LAYOUT_BY_VIBE = {
  polaroid: 'polaroid', y2k: 'y2k-scrapbook', neon: 'midnight-neon', cinema: 'cinema-story',
};

export function normalizeLayoutKey(key) {
  if (key === 'rounded-lg') return 'polaroid';
  return TEMPLATE_LAYOUTS[key] ? key : null;
}
