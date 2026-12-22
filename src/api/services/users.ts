import { api, type Query } from '../client';
import type { DeletionDto, DisplayNameCheckDto, MeDto, MyTeamInviteDto, PublicUserDto, Schema } from '../types';

export const usersApi = {
  me: () => api.get<MeDto>('/users/me'),
  /** Avatar is NOT accepted here (only "" to remove) — upload with mediaApi.uploadAvatar. */
  updateMe: (body: Partial<Pick<MeDto, 'firstName' | 'lastName' | 'displayName' | 'bio' | 'title' | 'socials' | 'location' | 'privateAccount' | 'cover'>> & { avatar?: '' }) =>
    api.patch<MeDto>('/users/me', body),
  /** E8: send taxonomy keys (labels are accepted too); 400 INVALID_INTEREST lists `details.invalid`. */
  setInterests: (interests: string[]) => api.put<MeDto>('/users/me/interests', { interests }),
  setMode: (mode: 'guest' | 'host') => api.patch<MeDto>('/users/me/mode', { mode }),
  updateSettings: (settings: Record<string, unknown>) => api.patch<MeDto>('/users/me/settings', settings),
  checkDisplayName: (name: string) => api.get<DisplayNameCheckDto>('/users/display-name/check', { query: { name } }),
  startEmailChange: (email: string) => api.post('/users/me/email', { email }),
  confirmEmailChange: (email: string, code: string) => api.post<MeDto>('/users/me/email/confirm', { email, code }),
  startPhoneChange: (phone: string) => api.post('/users/me/phone', { phone }),
  confirmPhoneChange: (phone: string, code: string) => api.post<MeDto>('/users/me/phone/confirm', { phone, code }),
  registerDevice: (token: string, platform: 'ios' | 'android', deviceId?: string, appVersion?: string) =>
    api.post('/users/me/devices', { token, platform, deviceId, appVersion }),
  removeDevice: (token: string) => api.delete(`/users/me/devices/${encodeURIComponent(token)}`),
  deletionStatus: () => api.get<DeletionDto>('/users/me/deletion'),
  /**
   * AUTH-07 — schedules deletion (grace period). A6: `password` is required when the account has one
   * (401 INVALID_CREDENTIALS if wrong); social-only accounts send none. 409 DELETION_BLOCKED lists `details.blockers`.
   */
  requestDeletion: (password?: string) => api.post<DeletionDto>('/users/me/deletion', password ? { password } : {}),
  blocks: (q?: Query) => api.page<PublicUserDto>('/users/me/blocks', q),
  favorites: (q?: Query) => api.page<import('../types').EventDto>('/users/me/favorites', q),
  get: (id: string) => api.get<PublicUserDto>(`/users/${id}`),
  /** `q` needs 2+ characters (400 QUERY_TOO_SHORT); combinable with `page`/`limit`. */
  search: (q: string, page = 1, limit = 20) => api.page<PublicUserDto>('/users/search', { q, page, limit }),
  /** S5: events a user attends. 403 ATTENDANCE_HIDDEN / PRIVATE_ACCOUNT when hidden. */
  events: (id: string, scope: 'upcoming' | 'past' = 'upcoming', page = 1, limit = 20) =>
    api.page<Schema<'UserEventCardDto'>>(`/users/${id}/events`, { scope, page, limit }),
  /** O4: pending team invitations for the signed-in user (push `team_invite` carries `inviteId`). */
  teamInvites: () => api.get<MyTeamInviteDto[]>('/users/me/team-invites'),
  acceptTeamInvite: (inviteId: string) => api.post<Schema<'AcceptTeamInviteResultDto'>>(`/team-invites/${inviteId}/accept`),
  declineTeamInvite: (inviteId: string) => api.post<Schema<'DeclineTeamInviteResultDto'>>(`/team-invites/${inviteId}/decline`),
  block: (id: string) => api.post(`/users/${id}/block`),
  unblock: (id: string) => api.delete(`/users/${id}/block`),
};
