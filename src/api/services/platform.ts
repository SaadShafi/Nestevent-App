import { api, putToPresignedUrl } from '../client';
import type { ContentDto, ContentKind, ContractDto, EventDto, MediaPurpose, OrganizationDto, PresignDto, TaxonomyEntryDto, TaxonomyKind } from '../types';

export const taxonomyApi = {
  /** CMS-01 lists. Send the `key` (e.g. `house`) to the API, show the `label`. */
  list: (kind: TaxonomyKind) => api.get<TaxonomyEntryDto[]>(`/taxonomy/${kind}`, { auth: 'none' }),
};

export const contentApi = {
  get: (kind: ContentKind) => api.get<ContentDto>(`/content/${kind}`, { auth: 'none' }),
  version: (kind: ContentKind, version: number) => api.get<ContentDto>(`/content/${kind}/versions/${version}`, { auth: 'none' }),
};

export const metaApi = {
  contract: () => api.get<ContractDto>('/meta/contract', { auth: 'none' }),
  paymentsConfig: () => api.get<{ publishableKey: string | null; methods?: string[] } & Record<string, unknown>>('/payments/config', { auth: 'none' }),
};

export const discoveryApi = {
  feed: (q: { cursor?: string; limit?: number; lat?: number; lng?: number; category?: string } = {}) => api.cursor<EventDto>('/discovery/feed', q),
  following: (q: { cursor?: string; limit?: number } = {}) => api.cursor<EventDto>('/discovery/following', q),
  featured: (page = 1) => api.page<EventDto>('/discovery/featured', { page }, { auth: 'none' }),
  /**
   * GST-02 Tonight. Send lat AND lng together (within 100 km) or neither — only one returns 400 LOCATION_INCOMPLETE.
   */
  tonight: (q: { lat?: number; lng?: number; page?: number; limit?: number } = {}) => {
    const hasLoc = q.lat != null && q.lng != null;
    return api.page<EventDto>('/discovery/tonight', { page: q.page, limit: q.limit, lat: hasLoc ? q.lat : undefined, lng: hasLoc ? q.lng : undefined }, { auth: 'none' });
  },
  topOrganizers: () => api.get<OrganizationDto[]>('/discovery/top-organizers', { auth: 'none' }),
  /** @deprecated Same keys as taxonomyApi.list('event_category'), without labels — use that instead. */
  categories: () => api.get<string[]>('/discovery/categories', { auth: 'none' }),
  /** @deprecated Use taxonomyApi.list('interest'). */
  interests: () => api.get<string[] | TaxonomyEntryDto[]>('/discovery/interests', { auth: 'none' }),
  search: (q: string, type: 'events' | 'organizations' | 'users' = 'events', extra: { lat?: number; lng?: number; page?: number } = {}) =>
    api.get<unknown>('/discovery/search', { query: { q, type, ...extra } }),
};

export const mediaApi = {
  presign: (body: { purpose: MediaPurpose; contentType: string; size: number; fileName?: string }) => api.post<PresignDto>('/media/presign', body),
  confirm: (key: string) => api.post<{ key: string; publicUrl: string; size: number; contentType: string }>('/media/confirm', { key }),
  confirmAvatar: (key: string, posterKey?: string) =>
    api.post<{ avatar: string; avatarType: 'image' | 'video'; avatarPoster?: string; durationSeconds?: number }>('/media/avatar/confirm', { key, posterKey }),
  confirmCheckoutUpload: (key: string) => api.post<{ key: string; fileName: string; contentType: string; size: number; verified: boolean; expiresAt: string }>('/media/checkout-uploads/confirm', { key }),
  remove: (key: string) => api.delete('/media', { key }),

  /** presign → PUT bytes → confirm. Returns the public URL to store on the entity. */
  upload: async (file: { uri: string; mimeType: string; size: number; name?: string }, purpose: MediaPurpose) => {
    const p = await mediaApi.presign({ purpose, contentType: file.mimeType, size: file.size, fileName: file.name });
    await putToPresignedUrl(p.uploadUrl, file.uri, p.headers);
    return mediaApi.confirm(p.key);
  },
  /** AUTH-08: photo, or MP4 ≤ 15 s / 10 MB with a poster image. */
  uploadAvatar: async (file: { uri: string; mimeType: string; size: number; name?: string }, poster?: { uri: string; mimeType: string; size: number }) => {
    const p = await mediaApi.presign({ purpose: 'avatar', contentType: file.mimeType, size: file.size, fileName: file.name });
    await putToPresignedUrl(p.uploadUrl, file.uri, p.headers);
    let posterKey: string | undefined;
    if (poster) {
      const pp = await mediaApi.presign({ purpose: 'avatar_poster', contentType: poster.mimeType, size: poster.size });
      await putToPresignedUrl(pp.uploadUrl, poster.uri, pp.headers);
      posterKey = pp.key;
    }
    return mediaApi.confirmAvatar(p.key, posterKey);
  },
  /** EVT-05 checkout file answer — send the returned key as `fileKey` in the order's answers. */
  uploadCheckoutFile: async (file: { uri: string; mimeType: string; size: number; name?: string }) => {
    const p = await mediaApi.presign({ purpose: 'checkout_upload', contentType: file.mimeType, size: file.size, fileName: file.name });
    await putToPresignedUrl(p.uploadUrl, file.uri, p.headers);
    return mediaApi.confirmCheckoutUpload(p.key);
  },
};
