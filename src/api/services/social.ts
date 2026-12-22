import { api, type Query } from '../client';
import type { CommentDto, ConversationDto, MessageAttachmentDto, MessageDto, NotificationDto, PostDto, PublicUserDto, ReportReceiptDto, ReportTarget, ReviewDto, ReviewSummaryDto, WaitlistEntryDto } from '../types';

export const postsApi = {
  feed: (q: { tab?: 'foryou' | 'following'; cursor?: string; limit?: number; hashtag?: string; eventId?: string } = {}) => api.cursor<PostDto>('/posts/feed', q),
  saved: (q: Query = {}) => api.page<PostDto>('/posts/saved', q),
  ofUser: (userId: string, q: Query = {}) => api.page<PostDto>(`/users/${userId}/posts`, q),
  /** Set `eventId` for a verified event post (TICKET_REQUIRED otherwise). */
  /** S1: `organizationId` (Owner / Event Manager) posts as the organization — always public. */
  create: (body: { media: { url: string; type: 'image' | 'video' }[]; caption?: string; location?: string; hashtags?: string[]; visibility?: 'public' | 'followers'; eventId?: string; organizationId?: string }) =>
    api.post<PostDto>('/posts', body),
  get: (id: string) => api.get<PostDto>(`/posts/${id}`),
  update: (id: string, body: Partial<Pick<PostDto, 'caption' | 'location' | 'visibility' | 'hashtags'>>) => api.patch<PostDto>(`/posts/${id}`, body),
  remove: (id: string) => api.delete(`/posts/${id}`),
  like: (id: string) => api.post<{ active: boolean; count: number }>(`/posts/${id}/like`),
  unlike: (id: string) => api.delete<{ active: boolean; count: number }>(`/posts/${id}/like`),
  save: (id: string) => api.post<{ active: boolean; count: number }>(`/posts/${id}/save`),
  unsave: (id: string) => api.delete<{ active: boolean; count: number }>(`/posts/${id}/save`),
  share: (id: string) => api.post(`/posts/${id}/share`),
  comments: (id: string, q: { sort?: 'best' | 'newest'; parentId?: string; page?: number; limit?: number } = {}) => api.page<CommentDto>(`/posts/${id}/comments`, q),
  comment: (id: string, text: string, parentId?: string) => api.post<CommentDto>(`/posts/${id}/comments`, { text, parentId }),
  deleteComment: (commentId: string) => api.delete(`/comments/${commentId}`),
  likeComment: (commentId: string) => api.post<{ active: boolean; count: number }>(`/comments/${commentId}/like`),
  unlikeComment: (commentId: string) => api.delete<{ active: boolean; count: number }>(`/comments/${commentId}/like`),
};

export const followsApi = {
  followUser: (id: string) => api.post<{ state: 'following' | 'requested' | 'none'; followers: number }>(`/users/${id}/follow`),
  unfollowUser: (id: string) => api.delete<{ state: string; followers: number }>(`/users/${id}/follow`),
  followers: (userId: string, q: Query = {}) => api.page<{ id: string; user: PublicUserDto; createdAt: string }>(`/users/${userId}/followers`, q),
  following: (userId: string, q: Query = {}) => api.page<{ id: string; user: PublicUserDto; createdAt: string }>(`/users/${userId}/following`, q),
  relationship: (userId: string) => api.get<Record<string, boolean>>(`/users/${userId}/relationship`),
  removeFollower: (userId: string) => api.delete(`/follows/followers/${userId}`),
  requests: (q: Query = {}) => api.page<{ id: string; user: PublicUserDto; createdAt: string }>('/follows/requests', q),
  acceptRequest: (id: string) => api.post(`/follows/requests/${id}/accept`),
  declineRequest: (id: string) => api.post(`/follows/requests/${id}/decline`),
  organizations: (q: Query = {}) => api.page<import('../types').OrganizationDto>('/follows/organizations', q),
};

export const reportsApi = {
  /** Repeating a report returns the same receipt. "other" needs a comment (≤100 chars, GST-04). */
  create: (targetType: ReportTarget, targetId: string, reason: string, comment?: string) => api.post<ReportReceiptDto>('/reports', { targetType, targetId, reason, comment }),
  mine: (q: Query = {}) => api.page<ReportReceiptDto>('/reports/mine', q),
};

export const messagingApi = {
  conversations: (q: { cursor?: string; limit?: number } = {}) => api.cursor<ConversationDto>('/conversations', q),
  open: (participantId: string) => api.post<ConversationDto>('/conversations', { participantId }),
  messages: (id: string, q: { cursor?: string; limit?: number } = {}) => api.cursor<MessageDto>(`/conversations/${id}/messages`, q),
  /** S1: up to 10 attachments in one message (400 TOO_MANY_ATTACHMENTS); `text` is optional when there are attachments. */
  send: (id: string, body: { text?: string; attachments?: MessageAttachmentDto[]; clientId?: string }) => api.post<MessageDto>(`/conversations/${id}/messages`, body),
  markRead: (id: string) => api.post(`/conversations/${id}/read`),
  deleteMessage: (messageId: string) => api.delete(`/conversations/messages/${messageId}`),
  /** M3 */
  unreadCount: () => api.get<{ unread: number }>('/conversations/unread-count'),
};

export const notificationsApi = {
  list: (q: { cursor?: string; limit?: number } = {}) => api.cursor<NotificationDto>('/notifications', q),
  read: (id: string) => api.post(`/notifications/${id}/read`),
  /** C8 */
  readAll: () => api.post<{ ok: boolean; marked: number }>('/notifications/read-all'),
  /** M3 */
  unreadCount: () => api.get<{ unread: number }>('/notifications/unread-count'),
  /** M5: `{pushEnabled, notificationPrefs, types}`. */
  preferences: () => api.get<import('../types').NotificationPreferencesDto>('/notifications/preferences'),
  /** M5: accepts only `pushEnabled` and `notificationPrefs`. */
  updatePreferences: (body: { pushEnabled?: boolean; notificationPrefs?: Record<string, boolean> }) =>
    api.patch<import('../types').NotificationPreferencesDto>('/notifications/preferences', body),
};

export const reviewsApi = {
  ofEvent: (eventId: string, q: Query = {}) => api.page<ReviewDto>(`/events/${eventId}/reviews`, q, { auth: 'none' }),
  summary: (eventId: string) => api.get<ReviewSummaryDto>(`/events/${eventId}/reviews/summary`, { auth: 'none' }),
  /** X18: `reasonCode` is `event_cancelled`, `event_not_ended` or `not_checked_in`. */
  mine: (eventId: string) => api.get<{ canReview: boolean; reason?: string; reasonCode?: 'event_cancelled' | 'event_not_ended' | 'not_checked_in'; review?: ReviewDto | null }>(`/events/${eventId}/reviews/me`),
  /** GST-01: only after a confirmed check-in and the event's end; 1–5 stars, ≤200 chars. */
  /** T5: `anonymous` hides your name and photo from others. */
  upsert: (eventId: string, rating: number, text?: string, anonymous?: boolean) => api.put<ReviewDto>(`/events/${eventId}/reviews/me`, { rating, text, anonymous }),
  ofOrganization: (orgId: string, q: Query = {}) => api.page<ReviewDto>(`/organizations/${orgId}/reviews`, q, { auth: 'none' }),
  organizationSummary: (orgId: string) => api.get<ReviewSummaryDto>(`/organizations/${orgId}/reviews/summary`, { auth: 'none' }),
};

export const waitlistApi = {
  join: (eventId: string, body: { ticketTypeId?: string; qty?: number } = {}) => api.post<WaitlistEntryDto>(`/events/${eventId}/waitlist`, body),
  leave: (eventId: string) => api.delete(`/events/${eventId}/waitlist`),
  mine: (eventId: string) => api.get<WaitlistEntryDto | null>(`/events/${eventId}/waitlist/me`),
  decline: (eventId: string) => api.post(`/events/${eventId}/waitlist/decline`),
  list: (eventId: string, q: Query = {}) => api.page<WaitlistEntryDto>(`/events/${eventId}/waitlist`, q),
  offer: (eventId: string, entryId: string) => api.post<WaitlistEntryDto>(`/events/${eventId}/waitlist/${entryId}/offer`),
};
