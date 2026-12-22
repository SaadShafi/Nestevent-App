import { api, newIdempotencyKey, type Query } from '../client';
import type {
  BoostDto,
  BoostPackagesDto,
  BoostSummaryDto,
  DepositDto,
  LedgerEntryDto,
  OrganizationAnalyticsDto,
  OrganizationDashboardDto,
  OrganizationDto,
  PostDto,
  Schema,
  OrganizationInput,
  PromoCodeDto,
  SmsBlastDto,
  SmsPreviewDto,
  TeamInvitePreviewDto,
  TeamMemberDto,
  TrackingLinkDto,
  WalletDto,
  WithdrawalDto,
} from '../types';

export const organizationsApi = {
  /** The deployed API rejects every query param on this route (page, limit, q, type…) — see API_GAPS.md B6. */
  /** Browse/search: `q`, `type` (org_type key), `category` (org_category key), `page`, `limit` — all combinable. */
  list: (q: { q?: string; type?: string; category?: string; page?: number; limit?: number } = {}) => api.page<OrganizationDto>('/organizations', q),
  mine: () => api.get<OrganizationDto[]>('/organizations/me'),
  top: (limit = 10) => api.get<OrganizationDto[]>('/organizations/top', { query: { limit } }),
  get: (id: string) => api.get<OrganizationDto>(`/organizations/${id}`),
  /** Active immediately — verification is optional and only adds the Verified badge. */
  create: (body: OrganizationInput & { name: string; type: string }) => api.post<OrganizationDto>('/organizations', body),
  update: (id: string, body: OrganizationInput) => api.patch<OrganizationDto>(`/organizations/${id}`, body),
  remove: (id: string) => api.delete(`/organizations/${id}`),
  /** O1 / X6: money in cents, conversion 0–100; `previous30Days` + `change` compare with the 30 days before. */
  dashboard: (id: string) => api.get<OrganizationDashboardDto>(`/organizations/${id}/dashboard`),
  /** X6: `comparison {previousRange, previous, change}` against the previous equal-length period. */
  analytics: (id: string, q: Query = {}) => api.get<OrganizationAnalyticsDto>(`/organizations/${id}/analytics`, { query: q }),
  /** Daily (or monthly) stats as CSV text (not the JSON envelope). */
  analyticsCsv: (id: string, q: { from?: string; to?: string; granularity?: 'day' | 'month'; eventId?: string } = {}) =>
    api.text(`/organizations/${id}/analytics/export.csv`, q),
  /** S2: posts made as this organization (public, paged). */
  posts: (id: string, page = 1, limit = 20) => api.page<PostDto>(`/organizations/${id}/posts`, { page, limit }),
  follow: (id: string) => api.post<{ state: string; followers: number }>(`/organizations/${id}/follow`),
  unfollow: (id: string) => api.delete<{ state: string; followers: number }>(`/organizations/${id}/follow`),
  followers: (id: string, q: Query = {}) => api.page<Record<string, unknown>>(`/organizations/${id}/followers`, q),
  verification: (id: string) => api.get<Record<string, unknown>>(`/organizations/${id}/verification`),
  saveVerification: (id: string, body: Record<string, unknown>) => api.put<Record<string, unknown>>(`/organizations/${id}/verification`, body),
  submitVerification: (id: string) => api.post<Record<string, unknown>>(`/organizations/${id}/verification/submit`),
  // Stripe Connect Express (payout account). Replaces the FS "Add Bank Details" form — see API_GAPS.md.
  stripeStatus: (id: string, refresh = false) =>
    api.get<{ connected: boolean; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; requirementsDue: string[] }>(
      `/organizations/${id}/stripe/status`,
      { query: { refresh } },
    ),
  stripeOnboardingLink: (id: string) => api.post<{ url: string; expiresAt: string }>(`/organizations/${id}/stripe/onboarding-link`),
  stripeDashboardLink: (id: string) => api.post<{ url: string }>(`/organizations/${id}/stripe/dashboard-link`),
  /** L2: the connected account's Stripe balance (the wallet endpoint stays the main source). */
  stripeBalance: (id: string) => api.get<Schema<'StripeBalanceDto'>>(`/organizations/${id}/stripe/balance`),
  stripePayouts: (id: string, q: { limit?: number; startingAfter?: string } = {}) => api.get<Schema<'StripePayoutListDto'>>(`/organizations/${id}/stripe/payouts`, { query: q }),
};

export const teamApi = {
  members: (orgId: string) => api.get<TeamMemberDto[]>(`/organizations/${orgId}/members`),
  /** MKT-10: sends a single-use invite email (72 h). Pending invites grant no access. */
  invite: (orgId: string, body: { email: string; name?: string; phone?: string; role: 'event_manager' | 'door_manager'; eventIds?: string[]; canSellAtDoor?: boolean }) =>
    api.post<TeamMemberDto>(`/organizations/${orgId}/members`, body),
  update: (orgId: string, memberId: string, body: Partial<Pick<TeamMemberDto, 'role' | 'eventIds' | 'canSellAtDoor' | 'name' | 'phone'>>) =>
    api.patch<TeamMemberDto>(`/organizations/${orgId}/members/${memberId}`, body),
  remove: (orgId: string, memberId: string) => api.delete(`/organizations/${orgId}/members/${memberId}`),
  revokeInvite: (orgId: string, inviteId: string) => api.delete(`/organizations/${orgId}/team-invites/${inviteId}`),
  resendInvite: (orgId: string, inviteId: string) => api.post(`/organizations/${orgId}/team-invites/${inviteId}/resend`),
  previewInvite: (token: string) => api.post<TeamInvitePreviewDto>('/team-invites/preview', { token }, { auth: 'none' }),
  acceptInvite: (token: string) => api.post<{ organizationId: string; memberId: string; role: string }>('/team-invites/accept', { token }),
};

export const walletApi = {
  get: (orgId: string) => api.get<WalletDto>(`/organizations/${orgId}/wallet`),
  transactions: (orgId: string, q: Query = {}) => api.page<LedgerEntryDto>(`/organizations/${orgId}/wallet/transactions`, q),
  withdrawals: (orgId: string, q: Query = {}) => api.page<WithdrawalDto>(`/organizations/${orgId}/withdrawals`, q),
  /** Owner only, min $25, verified payout account, nothing owed. */
  withdraw: (orgId: string, amount: number, idempotencyKey = newIdempotencyKey()) => api.post<WithdrawalDto>(`/organizations/${orgId}/withdrawals`, { amount }, { idempotencyKey }),
  withdrawal: (id: string) => api.get<WithdrawalDto>(`/withdrawals/${id}`),
  cancelWithdrawal: (id: string) => api.post<WithdrawalDto>(`/withdrawals/${id}/cancel`),
  deposits: (orgId: string, q: Query = {}) => api.page<DepositDto>(`/organizations/${orgId}/deposits`, q),
  /** Marketing top-up by card (boosts + SMS only, never withdrawable). Credited after Finance review. */
  deposit: (orgId: string, amount: number, idempotencyKey = newIdempotencyKey()) =>
    api.post<{ deposit: DepositDto; clientSecret: string | null; publishableKey: string | null; customer: string | null; ephemeralKey: string | null }>(`/organizations/${orgId}/deposits`, { amount }, { idempotencyKey }),
  depositDetail: (id: string) => api.get<DepositDto>(`/deposits/${id}`),
};

export const marketingApi = {
  promoCodes: (orgId: string, q: Query = {}) => api.page<PromoCodeDto>(`/organizations/${orgId}/promo-codes`, q),
  createPromo: (orgId: string, body: Partial<PromoCodeDto> & { code: string; discountType: 'percentage' | 'fixed'; value: number; eventId: string }) =>
    api.post<PromoCodeDto>(`/organizations/${orgId}/promo-codes`, body),
  promo: (id: string) => api.get<PromoCodeDto>(`/promo-codes/${id}`),
  updatePromo: (id: string, body: Partial<PromoCodeDto>) => api.patch<PromoCodeDto>(`/promo-codes/${id}`, body),
  deletePromo: (id: string) => api.delete(`/promo-codes/${id}`),
  pausePromo: (id: string) => api.post<PromoCodeDto>(`/promo-codes/${id}/pause`),
  resumePromo: (id: string) => api.post<PromoCodeDto>(`/promo-codes/${id}/resume`),

  trackingLinks: (orgId: string, q: Query = {}) => api.page<TrackingLinkDto>(`/organizations/${orgId}/tracking-links`, q),
  createTrackingLink: (orgId: string, body: { eventId: string; campaign: string; label?: string; destination?: string; channel?: TrackingLinkDto['channel'] }) =>
    api.post<TrackingLinkDto>(`/organizations/${orgId}/tracking-links`, body),
  trackingLink: (id: string, period: '7d' | '30d' | '90d' | 'all' = '30d') => api.get<TrackingLinkDto & Record<string, unknown>>(`/tracking-links/${id}`, { query: { period } }),
  /** MKT-03: 409 TRACKING_LINK_HAS_SALES — deactivate instead. */
  deleteTrackingLink: (id: string) => api.delete(`/tracking-links/${id}`),
  /** P3: rename / change channel or label of a link. */
  updateTrackingLink: (id: string, body: Schema<'UpdateTrackingLinkDto'>) => api.patch<TrackingLinkDto>(`/tracking-links/${id}`, body),
  activateTrackingLink: (id: string) => api.post<TrackingLinkDto>(`/tracking-links/${id}/activate`),
  deactivateTrackingLink: (id: string) => api.post<TrackingLinkDto>(`/tracking-links/${id}/deactivate`),
  recordClick: (eventSlug: string, ref?: string) => api.post<{ eventId: string | null; ref: string | null; attributed: boolean }>('/tracking/clicks', { eventSlug, ref }, { auth: 'none' }),

  smsBlasts: (orgId: string, q: { view?: 'pending' | 'active' | 'completed' | 'rejected'; page?: number } = {}) => api.page<SmsBlastDto>(`/organizations/${orgId}/sms-blasts`, q),
  smsPreview: (orgId: string, body: { scope: 'event' | 'all'; audience: 'current' | 'past' | 'both'; eventId?: string; message?: string }) =>
    api.post<SmsPreviewDto>(`/organizations/${orgId}/sms-blasts/preview`, body),
  createSms: (orgId: string, body: { scope: 'event' | 'all'; audience: 'current' | 'past' | 'both'; eventId?: string; message: string }) =>
    api.post<SmsBlastDto>(`/organizations/${orgId}/sms-blasts`, body),
  smsUsage: (orgId: string) => api.get<Record<string, unknown>>(`/organizations/${orgId}/sms-usage`),
  sms: (id: string) => api.get<SmsBlastDto>(`/sms-blasts/${id}`),
  updateSms: (id: string, body: Partial<SmsBlastDto>) => api.patch<SmsBlastDto>(`/sms-blasts/${id}`, body),
  cancelSms: (id: string) => api.post<SmsBlastDto>(`/sms-blasts/${id}/cancel`),
  sendSms: (id: string) => api.post<SmsBlastDto>(`/sms-blasts/${id}/send`),

  boostPackages: () => api.get<BoostPackagesDto>('/boosts/packages'),
  boostQuote: (durationDays: number) => api.get<{ durationDays: number; amount: number; currency: 'USD'; availableDurations: number[] }>('/boosts/quote', { query: { durationDays } }),
  boosts: (orgId: string, q: Query = {}) => api.page<BoostDto>(`/organizations/${orgId}/boosts`, q),
  /** P6: org-wide boost totals and reach. */
  boostsSummary: (orgId: string) => api.get<BoostSummaryDto>(`/organizations/${orgId}/boosts/summary`),
  /** Payment alone never makes a boost visible — every boost waits for admin review (ADM-10). */
  createBoost: (
    orgId: string,
    body: { eventId: string; durationDays: 1 | 3 | 7 | 14; funding: 'wallet' | 'card'; startMode: 'immediately' | 'scheduled'; startAt?: string },
    idempotencyKey = newIdempotencyKey(),
  ) => api.post<BoostDto>(`/organizations/${orgId}/boosts`, body, { idempotencyKey }),
  boost: (id: string) => api.get<BoostDto>(`/boosts/${id}`),
  cancelBoost: (id: string) => api.post<BoostDto>(`/boosts/${id}/cancel`),
};
