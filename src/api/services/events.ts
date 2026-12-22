import { api, type Paged, type Query } from '../client';
import type {
  AttendeeDto,
  AttendeesHiddenDto,
  CheckoutQuestionDto,
  CustomFeeDto,
  EventAnalyticsDto,
  EventDto,
  RecordRepaymentDto,
  EventInput,
  EventListQuery,
  FeePreviewDto,
  TicketGroupDto,
  TicketRuleDto,
  TicketTypeDto,
  TicketTypeInput,
  ValidityRuleDto,
} from '../types';

/** Headers for password-protected events: prefer the 6 h unlock token over resending the password. */
export function eventAccessHeaders(access?: { token?: string; password?: string; accessCode?: string }) {
  const h: Record<string, string> = {};
  if (access?.token) h['X-Event-Access'] = access.token;
  else if (access?.password) h['X-Event-Password'] = access.password;
  if (access?.accessCode) h['X-Ticket-Access-Code'] = access.accessCode;
  return h;
}

export const eventsApi = {
  list: (q: EventListQuery = {}) => api.page<EventDto>('/events', q as Query, { auth: 'none' }),
  mine: (q: { page?: number; limit?: number; tab?: 'live' | 'drafts' | 'in_review' | 'past' | 'cancelled' | 'suspended' | 'all'; q?: string } = {}) =>
    api.page<EventDto>('/events/mine', q),
  ofOrganization: (orgId: string, q: Query = {}) => api.page<EventDto>(`/organizations/${orgId}/events`, q),
  categories: () => api.get<{ key: string; label: string; count: number }[]>('/events/categories', { auth: 'none' }),
  get: (id: string, access?: Parameters<typeof eventAccessHeaders>[0]) => api.get<EventDto>(`/events/${id}`, { headers: eventAccessHeaders(access) }),
  unlock: (id: string, password: string) => api.post<{ accessToken: string; expiresAt: string }>(`/events/${id}/unlock`, { password }, { auth: 'none' }),
  /** `source`: direct | share | feed | search | tracking_link. */
  recordView: (id: string, source: 'direct' | 'share' | 'feed' | 'search' | 'tracking_link' = 'direct', ref?: string) => api.post(`/events/${id}/view`, { source, ref }, { auth: 'none' }),

  // Organizer
  create: (body: EventInput & { organizationId: string }) => api.post<EventDto>('/events', body),
  update: (id: string, body: EventInput) => api.patch<EventDto>(`/events/${id}`, body),
  remove: (id: string) => api.delete(`/events/${id}`),
  /** May return status `pending_review` under the admin review policy (EVT-01). 422 FEES_EXCEED_PRICE / EVENT_INCOMPLETE. */
  publish: (id: string) => api.post<EventDto>(`/events/${id}/publish`),
  unpublish: (id: string) => api.post<EventDto>(`/events/${id}/unpublish`),
  cancellationPreview: (id: string) => api.get<Record<string, unknown>>(`/events/${id}/cancellation-preview`),
  cancel: (id: string, body: { confirm?: boolean; reason?: string } = {}) => api.post<EventDto>(`/events/${id}/cancel`, body),
  cancellationStatus: (id: string) => api.get<Record<string, unknown>>(`/events/${id}/cancellation-status`),
  retryCancellation: (id: string) => api.post(`/events/${id}/cancellation/retry`),
  /** Record how an owed cancellation item (e.g. a cash door sale) was repaid. */
  recordRepayment: (id: string, itemId: string, body: RecordRepaymentDto) => api.post(`/events/${id}/cancellation/items/${itemId}/repayment`, body),
  feePreview: (id: string) => api.get<FeePreviewDto>(`/events/${id}/fee-preview`),
  setTerms: (id: string, body: string) => api.put<NonNullable<EventDto['terms']>>(`/events/${id}/terms`, { body }),
  setTheme: (id: string, theme: Record<string, string>) => api.patch(`/events/${id}/theme`, theme),
  extractTheme: (id: string) => api.post(`/events/${id}/theme/extract`),
  aiFlyer: (id: string, prompt: string, size = '1024x1024') => api.post<{ url: string } & Record<string, unknown>>(`/events/${id}/ai/flyer`, { prompt, size }),
  aiContent: (id: string, prompt: string) => api.post<Record<string, unknown>>(`/events/${id}/ai/content`, { prompt }),
  /** X6: includes `comparison`. Money in cents, conversion 0–100. */
  analytics: (id: string, q: Query = {}) => api.get<EventAnalyticsDto>(`/events/${id}/analytics`, { query: q }),
  salesSummary: (id: string) => api.get<Record<string, unknown>>(`/events/${id}/sales-summary`),
  /** Visible list → `data` is AttendeeDto[]; hidden by the host → `data` is `{count, visible: false}` (branch on Array.isArray). */
  attendees: (id: string, q: Query = {}) => api.page<AttendeeDto>(`/events/${id}/attendees`, q) as Promise<Paged<AttendeeDto> | { data: AttendeesHiddenDto; pagination?: undefined }>,

  addTicketType: (id: string, body: TicketTypeInput) => api.post<TicketTypeDto>(`/events/${id}/ticket-types`, body),
  updateTicketType: (id: string, ttId: string, body: TicketTypeInput) => api.patch<TicketTypeDto>(`/events/${id}/ticket-types/${ttId}`, body),
  /** EVT-11: 409 TICKET_TYPE_IN_USE when it was ever issued — hide/disable instead. */
  removeTicketType: (id: string, ttId: string) => api.delete(`/events/${id}/ticket-types/${ttId}`),

  ticketGroups: (id: string) => api.get<TicketGroupDto[]>(`/events/${id}/ticket-groups`),
  addTicketGroup: (id: string, body: Omit<TicketGroupDto, 'id'>) => api.post<TicketGroupDto>(`/events/${id}/ticket-groups`, body),
  updateTicketGroup: (id: string, groupId: string, body: Partial<TicketGroupDto>) => api.patch<TicketGroupDto>(`/events/${id}/ticket-groups/${groupId}`, body),
  removeTicketGroup: (id: string, groupId: string) => api.delete(`/events/${id}/ticket-groups/${groupId}`),

  ticketRules: (id: string) => api.get<TicketRuleDto[]>(`/events/${id}/ticket-rules`),
  addTicketRule: (id: string, body: Omit<TicketRuleDto, 'id' | 'preview' | 'active'> & { active?: boolean }) => api.post<TicketRuleDto>(`/events/${id}/ticket-rules`, body),
  updateTicketRule: (id: string, ruleId: string, body: Partial<TicketRuleDto>) => api.patch<TicketRuleDto>(`/events/${id}/ticket-rules/${ruleId}`, body),
  removeTicketRule: (id: string, ruleId: string) => api.delete(`/events/${id}/ticket-rules/${ruleId}`),

  customFees: (id: string) => api.get<CustomFeeDto[]>(`/events/${id}/custom-fees`),
  addCustomFee: (id: string, body: Omit<CustomFeeDto, 'id' | 'active'> & { active?: boolean }) => api.post<CustomFeeDto>(`/events/${id}/custom-fees`, body),
  updateCustomFee: (id: string, feeId: string, body: Partial<CustomFeeDto>) => api.patch<CustomFeeDto>(`/events/${id}/custom-fees/${feeId}`, body),
  removeCustomFee: (id: string, feeId: string) => api.delete(`/events/${id}/custom-fees/${feeId}`),

  checkoutQuestions: (id: string) => api.get<CheckoutQuestionDto[]>(`/events/${id}/checkout-questions`),
  addQuestion: (id: string, body: Omit<CheckoutQuestionDto, 'id'>) => api.post<CheckoutQuestionDto>(`/events/${id}/checkout-questions`, body),
  updateQuestion: (id: string, qId: string, body: Partial<CheckoutQuestionDto>) => api.patch<CheckoutQuestionDto>(`/events/${id}/checkout-questions/${qId}`, body),
  removeQuestion: (id: string, qId: string) => api.delete(`/events/${id}/checkout-questions/${qId}`),

  validity: (id: string) => api.get<{ enabled: boolean; rules: ValidityRuleDto[] }>(`/events/${id}/ticket-validity`),
  setValidity: (id: string, body: { enabled: boolean; rules?: ValidityRuleDto[] }) => api.put<{ enabled: boolean; rules: ValidityRuleDto[] }>(`/events/${id}/ticket-validity`, body),

  invites: (id: string, q: Query = {}) => api.page<{ id: string; userId?: string; email?: string; phone?: string; status: string }>(`/events/${id}/invites`, q),
  invite: (id: string, invites: { userId?: string; email?: string; phone?: string }[]) => api.post(`/events/${id}/invites`, { invites }),
  revokeInvite: (id: string, inviteId: string) => api.delete(`/events/${id}/invites/${inviteId}`),
  respondToInvite: (id: string, accept: boolean) => api.post(`/events/${id}/invites/respond`, { accept }),
  acceptInviteToken: (token: string) => api.post(`/events/invites/accept/${token}`),

  favorite: (id: string) => api.post<{ active: boolean; count: number }>(`/events/${id}/favorite`),
  unfavorite: (id: string) => api.delete<{ active: boolean; count: number }>(`/events/${id}/favorite`),
};
