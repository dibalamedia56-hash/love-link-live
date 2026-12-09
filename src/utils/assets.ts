const base = import.meta.env.BASE_URL || '/';

export const ASSET_IMAGES = {
  heroBanner: `${base}src/assets/images/hero_romance_banner_1796823338718.jpg`,
  liveRoomBanner: `${base}src/assets/images/live_room_party_1796823338703.jpg`,
  avatar1: `${base}src/assets/images/profile_avatar_1_1796823338867.jpg`,
  avatar2: `${base}src/assets/images/profile_avatar_2_1796823338646.jpg`,
  avatar3: `${base}src/assets/images/profile_avatar_3_1796823338325.jpg`,
  avatar4: `${base}src/assets/images/profile_avatar_4_1796823338401.jpg`,
};

export const PRESET_AVATARS = [
  ASSET_IMAGES.avatar1,
  ASSET_IMAGES.avatar2,
  ASSET_IMAGES.avatar3,
  ASSET_IMAGES.avatar4,
];

export function resolveAssetUrl(pathOrDataUrl: string | undefined, fallback = ASSET_IMAGES.avatar1): string {
  if (!pathOrDataUrl) return fallback;
  if (pathOrDataUrl.startsWith('/src/assets/images/')) {
    return `${base}${pathOrDataUrl.slice(1)}`;
  }
  return pathOrDataUrl;
}

export function apiUrl(path: string): string {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  return `${apiBase}${path}`;
}
