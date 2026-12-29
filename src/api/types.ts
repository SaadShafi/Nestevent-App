/**
 * DTOs of "Nest Event API (v1)" (Postman collection). Money is integer cents (USD), dates are ISO-8601 UTC,
 * ids are 24-char hex. Fields marked optional are optional in the API examples.
 */
import type { components } from './openapi';

/** Exact server schema by name (generated from Swagger — `npm run api:types`). */
export type Schema<K extends keyof components['schemas']> = components['schemas'][K];

export type Id = string;
export type Cents = number;
export type Iso = string;

// ---------- Auth / users ----------
export type TokensDto = { accessToken: string; refreshToken: string; accessExpiresIn: number; refreshExpiresAt: Iso; tokenType?: 'Bearer' };

export type PublicUserDto = {
  id: Id;
  firstName: string;
  lastName: string;
  displayName: string;
  avatar?: string | null;
  avatarType?: 'image' | 'video';
  avatarPoster?: string | null;
  cover?: string | null;
  bio?: string;
  title?: string;
  interests?: string[];
  location?: { city?: string; state?: string; country?: string; address?: string; zipcode?: string; lat?: number; lng?: number; label?: string };
  socials?: { instagram?: string; x?: string; youtube?: string; snapchat?: string; tiktok?: string };
  verified?: boolean;
  stats?: { posts: number; followers: number; following: number };
  privateAccount?: boolean;
  relationship?: { following?: boolean; followedBy?: boolean; requested?: boolean; blocked?: boolean; blockedByMe?: boolean; blockedBy?: boolean };
  /** H2: followers of this user that the viewer also follows. */
  mutualFollowers?: number;
  /** E5: `null` when the server has no public web origin — hide Share then. */
  shareUrl?: string | null;
  createdAt?: Iso;
};

export type MeDto = PublicUserDto & {
  status: 'active' | 'suspended' | 'pending_deletion' | 'deleted';
  termsAcceptedVersion?: number | null;
  currentTermsVersion?: number | null;
  termsAcceptanceRequired?: boolean;
  deletion?: DeletionDto | null;
  email?: string;
  phone?: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  roles: string[];
  preferredMode: 'guest' | 'host';
  settings?: Record<string, unknown>;
  linkedProviders?: ('google' | 'apple')[];
  hasPassword?: boolean;
};

export type AuthResultDto = {
  user: MeDto;
  tokens: TokensDto;
  isNew?: boolean;
  termsAcceptanceRequired: boolean;
  currentTermsVersion?: number | null;
  verificationSent?: boolean;
  /** A3: register / login / social say which verify screens are still needed. */
  emailVerificationRequired?: boolean;
  phoneVerificationRequired?: boolean;
};
export type RegisterInput = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  /** Required (E.164, e.g. +14155552671) since the A3 decision. */
  phone: string;
  mode?: 'guest' | 'host';
  /** A4: accept the Terms on the register screen to skip the gate afterwards. */
  acceptedTermsVersion?: number;
};

export type CodeSentDto = { ok: boolean; channel: 'email' | 'sms'; codeLength: number; expiresInSeconds: number; cooldownSeconds: number; devCode?: string };
export type TermsStatusDto = { currentVersion: number | null; acceptedVersion: number | null; acceptanceRequired: boolean; acceptedAt?: Iso };
export type DeletionDto = { status: string; requestedAt?: Iso; scheduledFor?: Iso; blockers?: string[]; graceDays?: number };
export type SessionDto = { id: Id; createdAt: Iso; lastUsedAt?: Iso; userAgent?: string; ip?: string; deviceId?: string; deviceName?: string; expiresAt: Iso; current: boolean; scope: 'user' | 'admin' };
export type DisplayNameCheckDto = { name: string; available: boolean; suggestions: string[] };

// ---------- Taxonomy / content / meta ----------
export type TaxonomyKind = 'event_category' | 'org_type' | 'org_category' | 'interest' | 'report_reason';
export type TaxonomyEntryDto = { key: string; label: string; sortOrder: number };
export type ContentKind = 'terms' | 'privacy' | 'faq' | 'walkthrough';
export type ContentDto = {
  kind: ContentKind;
  version: number;
  title: string;
  body?: string;
  items?: { question?: string; answer?: string; title?: string; body?: string; image?: string }[];
  publishedAt: Iso;
};
export type ContractDto = {
  apiVersion: string;
  otpLength: { user: number; admin: number };
  passwordPolicy?: Record<string, unknown>;
  minClientVersions: Record<'web' | 'ios' | 'android' | 'admin', string>;
  currency: 'USD';
  enums?: Record<string, string[]>;
  /** Display text for codes: show the label, fall back to the raw code only for unknown values. */
  labels?: { deletionBlockers?: Record<string, string>; walletTransactionTypes?: Record<string, string>; refundReasons?: Record<string, string> } & Record<string, Record<string, string> | undefined>;
  share?: { origin: string | null; routes: Record<string, string> };
};

// ---------- Organizations ----------
export type OrgRole = 'owner' | 'event_manager' | 'door_manager';
export type VerificationStatus = 'unverified' | 'pending' | 'approved' | 'rejected' | 'changes_requested' | 'revoked';
export type OrganizationDto = {
  id: Id;
  name: string;
  slug: string;
  type: string;
  categories: string[];
  genres?: string[];
  description?: string;
  logo?: string | null;
  cover?: string | null;
  email?: string;
  phone?: string;
  socials?: PublicUserDto['socials'];
  location?: { address?: string; city?: string; state?: string; country?: string; zipcode?: string; lat?: number; lng?: number };
  sellingRegions?: string[];
  ownerId: Id;
  status: 'active' | 'suspended';
  verified: boolean;
  inReview?: boolean;
  verificationStatus: VerificationStatus;
  /** `revenue` only for Owner / Event Managers. */
  stats?: { followers?: number; events?: number; ticketsSold?: number; attendees?: number; revenue?: Cents };
  /** `null` until the first review. */
  rating?: { avg: number; count: number } | null;
  stripe?: { connected?: boolean; chargesEnabled?: boolean; payoutsEnabled?: boolean };
  myRole?: OrgRole | null;
  /** O5: the viewer's membership (only on GET /organizations/me and for members). */
  myMembership?: MyMembershipDto | null;
  following?: boolean;
  shareUrl?: string | null;
  createdAt: Iso;
};
export type MyMembershipDto = { role: OrgRole; eventIds: Id[]; canSellAtDoor: boolean };
export type OrganizationInput = Partial<Pick<OrganizationDto, 'name' | 'type' | 'categories' | 'genres' | 'description' | 'logo' | 'cover' | 'email' | 'phone' | 'socials' | 'location'>>;

// ---------- Events ----------
export type EventStatusDto = 'draft' | 'pending_review' | 'published' | 'suspended' | 'cancelled' | 'completed';
export type EventVisibilityDto = 'public' | 'private' | 'invite_only' | 'password';
export type TicketTypeDto = {
  id: Id;
  name: string;
  price: Cents;
  quantity: number;
  sold: number;
  available: number;
  minPerOrder: number;
  maxPerOrder: number;
  maxPerUser?: number;
  salesStartAt?: Iso | null;
  salesEndAt?: Iso | null;
  ageRestriction?: 'none' | '18+' | '21+' | string;
  description?: string;
  accessArea?: string;
  checkoutNote?: string;
  isGuestList: boolean;
  enabled: boolean;
  hidden: boolean;
  requiresAccessCode?: boolean;
  transferable?: boolean;
  onSale: boolean;
  /** K3: default true. When off, joining the waitlist returns 409 WAITLIST_DISABLED. */
  waitlistEnabled?: boolean;
  /** X8: returned to organization members only. */
  accessCode?: string | null;
  status: 'available' | 'sold_out' | 'locked' | 'not_on_sale' | 'ended' | string;
  lockReason?: string | null;
  groupId?: Id | null;
  /** Buyer's real per-ticket price incl. buyer-paid fees — show this, not `price`. */
  allInPrice: Cents;
  organizerNet?: Cents;
};
export type TicketTypeInput = Partial<Omit<TicketTypeDto, 'id' | 'sold' | 'available' | 'onSale' | 'status' | 'lockReason' | 'allInPrice' | 'organizerNet'>>;
export type TicketGroupDto = { id: Id; name: string; description?: string; visibility: 'visible' | 'hidden'; ticketTypeIds: Id[]; sortOrder?: number };
export type TicketRuleDto = { id: Id; controlledTicketTypeId: Id; dependsOnTicketTypeId: Id; condition: 'sells_out' | 'cant_buy_until'; active: boolean; preview?: string; unlockAt?: Iso };
/** F5: `fixed` amount = integer cents per paid ticket; `percentage` = plain percent 0–100, max 2 decimals (not bps). */
export type CustomFeeDto = { id: Id; name: string; type: 'fixed' | 'percentage'; amount: number; scope: 'entire_event' | 'ticket_types'; ticketTypeIds?: Id[]; active: boolean };
export type CheckoutQuestionDto = { id: Id; question: string; type: 'text' | 'single_select' | 'multi_select' | 'file_upload'; options?: string[]; required: boolean; sortOrder?: number; version?: number };
export type ValidityRuleDto = { id?: Id; ticketTypeId: Id; type: 'date_time' | 'date_only' | 'duration'; startAt?: Iso; endAt?: Iso; durationMinutes?: number };
export type EventLocationDto = { address?: string; city?: string; state?: string; country?: string; zipcode?: string; lat?: number; lng?: number };
export type EventDto = {
  id: Id;
  organizationId: Id;
  organization?: Partial<OrganizationDto>;
  title: string;
  slug: string;
  tagline?: string;
  description?: string;
  category?: string;
  genre?: string;
  lineup?: string;
  faqs?: string;
  rules?: string;
  dressCode?: string;
  parking?: string;
  cover?: string | null;
  flyer?: string | null;
  gallery?: string[];
  startAt: Iso;
  endAt: Iso;
  timezone: string;
  venueName?: string;
  location?: EventLocationDto;
  visibility: EventVisibilityDto | string;
  unlocked?: boolean;
  attendance: 'ticketed' | 'rsvp';
  showAttendeesPublic?: boolean;
  /** E7: always a full object; `enabled: false` means no guest list. */
  guestList?: {
    enabled: boolean;
    capacity: number;
    eligibility: 'complete_public_profile' | 'public_profile' | 'anyone' | (string & {});
    contactCapture?: string;
    marketingConsent?: string;
    /** E1 (detail only): `remaining: 0` = Full. */
    registered?: number | null;
    remaining?: number | null;
  };
  ticketTypes: TicketTypeDto[];
  ticketGroups?: TicketGroupDto[];
  ticketRules?: TicketRuleDto[];
  customFees?: CustomFeeDto[];
  checkoutQuestions?: CheckoutQuestionDto[];
  ticketValidity?: { enabled: boolean; rules: ValidityRuleDto[] };
  confirmationMessage?: string;
  rating?: { avg: number; count: number } | null;
  priceFrom?: Cents;
  priceFromFace?: Cents;
  feePayer?: 'buyer' | 'organizer';
  doorSales?: { enabled: boolean; ticketTypeIds: Id[]; tender: 'cash' | 'card' | 'both' };
  terms?: { version: number; body: string; templateVersion?: number; customized?: boolean; updatedAt?: Iso } | null;
  review?: { submittedAt?: Iso; decidedAt?: Iso; note?: string; history?: unknown[] };
  attendanceLocked?: boolean;
  attendanceLockReason?: string;
  featured?: boolean;
  currency: 'USD';
  theme?: { primary?: string; secondary?: string } & Record<string, unknown>;
  status: EventStatusDto;
  publishedAt?: Iso | null;
  boosted?: boolean;
  /** C2: the counter is `views` (not `pageViews`); `attendeeAvatars` = up to 3 `{id, name, avatar}`. */
  stats?: Partial<Schema<'EventStatsDto'>>;
  /** E3 */
  viewer?: Partial<Schema<'EventViewerDto'>> & { role?: OrgRole | null };
  waitlistEnabled?: boolean;
  shareUrl?: string | null;
  version: number;
  createdAt: Iso;
  updatedAt: Iso;
};
export type EventInput = Partial<
  Omit<EventDto, 'id' | 'slug' | 'organization' | 'ticketTypes' | 'status' | 'publishedAt' | 'stats' | 'viewer' | 'version' | 'createdAt' | 'updatedAt' | 'rating' | 'priceFrom' | 'priceFromFace'>
> & { ticketTypes?: TicketTypeInput[]; password?: string; version?: number };
export type EventListQuery = {
  page?: number;
  limit?: number;
  q?: string;
  category?: string;
  city?: string;
  date?: string;
  from?: Iso;
  to?: Iso;
  priceMin?: Cents;
  priceMax?: Cents;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  organizationId?: Id;
  tonight?: boolean;
  free?: boolean;
  weekend?: boolean;
  featured?: boolean;
  sort?: 'soon' | 'popular' | 'newest' | 'price_asc' | 'price_desc' | 'featured';
  /** H3: needs lat/lng (LOCATION_REQUIRED) and must be below radiusKm (INVALID_DISTANCE_RANGE). */
  radiusMinKm?: number;
  /** E4: `past` with organizationId lists an organization's public past events. */
  scope?: 'upcoming' | 'past';
};
export type FeePreviewDto = {
  current: 'buyer' | 'organizer';
  selectable: boolean;
  orgOverride: boolean;
  summary: string;
  options: { payer: 'buyer' | 'organizer'; tickets: { ticketTypeId: Id; name: string; price: Cents; customFees: Cents; platformFee: Cents; processingFee: Cents; tax: Cents; buyerTotal: Cents; organizerNet: Cents; valid: boolean; error?: string }[] }[];
  currency: 'USD';
};

// ---------- Orders / tickets ----------
export type OrderLineInput = { ticketTypeId: Id; qty: number };
export type OrderAnswerInput = { questionId: Id; text?: string; values?: string[]; fileKey?: string };
export type FeeLineDto = { key: string; label: string; amount: Cents };
export type QuoteDto = {
  lines: { ticketTypeId: Id; name: string; unitPrice: Cents; qty: number; lineTotal: Cents }[];
  quantity: number;
  subtotal: Cents;
  discount: Cents;
  promoCode?: string | null;
  ticketTotal: Cents;
  customFees: { feeId: Id; name: string; type: 'fixed' | 'percentage'; amount: Cents }[];
  customFeesTotal: Cents;
  platformFee: Cents;
  processingFee: Cents;
  serviceFee: Cents;
  tax: Cents;
  taxLabel?: string;
  total: Cents;
  currency: 'USD';
  /** Render exactly as returned (amounts only — never show percentages to buyers). */
  feeLines: FeeLineDto[];
  requiresPayment: boolean;
  termsVersion?: number | null;
};
export type OrderStatusDto = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refund_requested' | 'refunded' | 'refund_declined' | 'partially_refunded';
export type OrderDto = Omit<QuoteDto, 'quantity' | 'requiresPayment' | 'termsVersion'> & {
  id: Id;
  orderNumber: string;
  userId: Id;
  eventId: Id;
  event?: Partial<EventDto>;
  buyer?: { id?: Id; name?: string; email?: string; avatar?: string };
  organizationId: Id;
  source: 'purchase' | 'rsvp' | 'complimentary' | 'door';
  refundedAmount: Cents;
  breakdown?: { organizerNet: Cents; platformFeePayer: 'buyer' | 'organizer'; processingFeePayer: 'buyer' | 'organizer' } & Record<string, unknown>;
  door?: { tender: 'cash' | 'card'; amountCollected: Cents; receiptReference?: string; collectedAt: Iso };
  confirmationMessage?: string;
  terms?: { version?: number; acceptedAt?: Iso };
  status: OrderStatusDto;
  /** T4: the buyer's free text is `note` (not `details`). */
  refund?: Partial<Schema<'OrderRefundInfoDto'>> | null;
  answers?: { questionId: Id; question: string; type: string; text?: string; values?: string[]; hasFile?: boolean; fileName?: string }[];
  trackingRef?: string;
  ticketCount: number;
  scannedCount: number;
  expiresAt?: Iso;
  createdAt: Iso;
};
export type CreateOrderInput = {
  eventId: Id;
  lines: OrderLineInput[];
  promoCode?: string;
  paymentMethod?: 'card';
  acceptedTermsVersion?: number;
  answers?: OrderAnswerInput[];
  trackingRef?: string;
  contact?: { email?: string; phone?: string; marketingConsent?: boolean };
};
/** K1: `customer` + `ephemeralKey` enable PaymentSheet saved cards (both `null` when unavailable). */
export type CreateOrderResultDto = { order: OrderDto; clientSecret: string | null; publishableKey: string | null; customer?: string | null; ephemeralKey?: string | null; requiresPayment: boolean; confirmationMessage?: string; alreadyRegistered?: boolean };
export type TicketDto = {
  id: Id;
  code: string;
  /** Signed QR content (`NEST2|…`). Render as the QR code; send verbatim to /scan. */
  qrPayload: string;
  orderId: Id;
  orderNumber: string;
  eventId: Id;
  event?: Partial<EventDto>;
  ticketTypeId: Id;
  ticketTypeName: string;
  ownerId: Id;
  holderName: string;
  price: Cents;
  currency: 'USD';
  complimentary: boolean;
  isGuestList: boolean;
  status: 'valid' | 'used' | 'refunded' | 'cancelled' | 'void';
  scannedAt?: Iso | null;
  /** T1: no `validUntil` = "No expiry". */
  validity?: Partial<Schema<'TicketValidityDto'>>;
  holder?: { id: Id; name: string; avatar?: string };
  transferable: boolean;
  createdAt: Iso;
};
/** T2: transfer returns the recipient, not a ticket. */
export type TransferResultDto = Schema<'TransferResultDto'>;
export type ScanResult = 'valid' | 'already_used' | 'invalid' | 'wrong_event' | 'not_yet_valid' | 'expired' | 'revoked' | 'refunded' | 'refund_pending' | 'not_valid';
export type ScanResultDto = { result: ScanResult; ticket?: TicketDto; holderTickets?: TicketDto[]; holder?: { id?: Id; name?: string; avatar?: string }; message?: string };
export type ScanStatsDto = Schema<'ScanStatsDto'>;
/** X5: one past door sale (GET /events/:id/door-sales). */
export type DoorSaleOrderDto = Schema<'DoorSaleOrderDto'>;
export type RefundDto = {
  id: Id;
  orderId: Id;
  ticketIds: Id[];
  amount: Cents;
  status: 'pending' | 'succeeded' | 'failed';
  source: string;
  reason?: string;
  createdAt: Iso;
};
export type DoorSaleDto = {
  order: { id: Id; orderNumber: string; tender: 'cash' | 'card'; amountCollected: Cents; receiptReference?: string; total: Cents; ticketCount: number; createdAt: Iso };
  tickets: TicketDto[];
  replayed: boolean;
};

// ---------- Organizer money / marketing ----------
export type WalletDto = {
  currency: 'USD';
  pendingEarnings: Cents;
  held: Cents;
  available: Cents;
  reserved: Cents;
  owed: Cents;
  paidOut: Cents;
  withdrawable: Cents;
  marketing: Cents;
  marketingReserved: Cents;
  minimumWithdrawal: Cents;
  payoutAccountReady: boolean;
  /** B4: Stripe Express status. `onboardingRequired` → show "Connect payouts" (owner only). */
  payoutAccount?: { connected: boolean; detailsSubmitted: boolean; payoutsEnabled: boolean; onboardingRequired: boolean };
  /** F9: server-computed eligibility. Enable Withdraw only when `canWithdraw`; cap at `maxAmount`. */
  withdrawal?: { canWithdraw: boolean; maxAmount: Cents; minimum: Cents; reasons: WithdrawalBlockReason[] };
  events: { eventId: Id; eventTitle: string; endAt: Iso; pending: Cents; available: Cents; reserved: Cents; held: boolean; maturesAt: Iso }[];
};
export type WithdrawalBlockReason =
  | 'NOT_OWNER'
  | 'ORGANIZATION_SUSPENDED'
  | 'PAYOUT_ACCOUNT_NOT_READY'
  | 'OUTSTANDING_BALANCE'
  | 'NOTHING_AVAILABLE'
  | 'BELOW_MINIMUM'
  | (string & {});
export type StripeStatusDto = { connected: boolean; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; accountId?: string; requirementsDue?: string[] };
export type LedgerEntryDto = { id: Id; type: string; amount: Cents; eventId?: Id; orderId?: Id; refType?: string; refId?: Id; createdAt: Iso };
export type WithdrawalDto = {
  id: Id;
  amount: Cents;
  status: 'pending' | 'on_hold' | 'rejected' | 'cancelled' | 'processing' | 'transferred' | 'failed' | 'paid';
  holdReason?: string;
  rejectReason?: string;
  failureReason?: string;
  history: { status: string; at: Iso; reason?: string }[];
  createdAt: Iso;
};
export type DepositDto = {
  id: Id;
  amount: Cents;
  status: 'payment_pending' | 'pending_review' | 'approved' | 'rejected' | 'refund_pending' | 'refunded' | 'refund_failed' | 'payment_failed';
  rejectReason?: string;
  createdAt: Iso;
};
export type BoostDto = {
  id: Id;
  organizationId: Id;
  eventId: Id;
  durationDays: number;
  amount: Cents;
  funding: 'wallet' | 'card';
  startMode: 'immediately' | 'scheduled';
  requestedStartAt?: Iso;
  startAt?: Iso;
  endAt?: Iso;
  status: 'pending_payment' | 'pending_review' | 'scheduled' | 'active' | 'completed' | 'rejected' | 'stopped' | 'failed' | 'cancelled';
  clientSecret?: string;
  publishableKey?: string;
  reviewNote?: string;
  /** P6 */
  performance?: BoostPerformanceDto;
  createdAt: Iso;
};
export type BoostPerformanceDto = Schema<'BoostPerformanceDto'>;
export type BoostSummaryDto = Schema<'BoostSummaryDto'>;
export type BoostPackagesDto = { packages: { days: number; price: Cents }[]; minBudget: Cents; currency: 'USD' };
export type SmsBlastDto = {
  id: Id;
  eventId?: Id;
  scope: 'event' | 'all';
  audience: 'current' | 'past' | 'both';
  message: string;
  segmentsPerMessage: number;
  recipientCount: number;
  estimatedCost: Cents;
  actualCost?: Cents;
  counts: { sent: number; delivered: number; failed: number; skipped: number; pending: number };
  status: 'pending_review' | 'queued' | 'sending' | 'completed' | 'failed' | 'rejected' | 'cancelled';
  view: 'pending' | 'active' | 'completed' | 'rejected';
  reviewReasons?: string[];
  reviewNote?: string;
  createdAt: Iso;
};
export type SmsPreviewDto = {
  recipients: number;
  excludedNoConsent: number;
  excludedSuppressed: number;
  segmentsPerMessage: number;
  totalSegments: number;
  segmentCost: Cents;
  expectedSpend: Cents;
  segmentsRemainingToday: number;
  capResetsAt: Iso;
  marketingBalance: Cents;
  sufficientBalance: boolean;
  withinDailyCap: boolean;
  requiresReview: boolean;
  reviewReasons: string[];
  senderBlocked: boolean;
  topUpHint?: string;
  topUpAmount?: Cents;
};
export type PromoCodeDto = {
  id: Id;
  organizationId: Id;
  eventId: Id;
  code: string;
  discountType: 'percentage' | 'fixed';
  value: number;
  appliesToTicketTypeIds: Id[];
  usageLimit?: number | null;
  perUserLimit?: number | null;
  startsAt?: Iso;
  expiresAt?: Iso;
  status: 'active' | 'paused';
  stats?: { uses?: number; orders?: number; tickets?: number; revenue?: Cents; discounts?: Cents; conversion?: number };
  createdAt: Iso;
};
export type TrackingLinkDto = {
  id: Id;
  eventId: Id;
  campaign: string;
  label?: string;
  destination: string;
  ref: string;
  channel?: Schema<'TrackingLinkDto'>['channel'];
  lastClickAt?: Iso | null;
  lastOrderAt?: Iso | null;
  lastActivityAt?: Iso | null;
  url: string | null;
  publishable: boolean;
  deletable: boolean;
  stats: { clicks: number; uniqueClicks: number; orders: number; tickets: number; revenue: Cents; netRevenue: Cents; refunds: number; conversion: number };
  active: boolean;
  createdAt: Iso;
};
export type TeamMemberDto = {
  id: Id;
  organizationId: Id;
  userId?: Id;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  role: OrgRole;
  eventIds: Id[];
  status: string;
  canSellAtDoor: boolean;
  kind: 'member' | 'invite';
  inviteExpiresAt?: Iso;
  createdAt: Iso;
};
/** O4: an invitation for the signed-in user (GET /users/me/team-invites). */
export type MyTeamInviteDto = Schema<'MyTeamInviteDto'>;
export type TeamInvitePreviewDto = { organizationId: Id; organizationName: string; organizationLogo?: string; role: OrgRole; emailHint: string; status: 'pending' | 'expired' | 'accepted' | 'revoked'; expiresAt: Iso };

// ---------- Social / messaging / notifications / reviews ----------
export type PostDto = {
  id: Id;
  author: { id: Id; name: string; avatar?: string; verified?: boolean; kind?: 'user' | 'organization' };
  /** S1: set on organization posts (always public). */
  organizationId?: Id | null;
  eventId?: Id | null;
  event?: Partial<EventDto> | null;
  verifiedEvent: boolean;
  media: { url: string; type: 'image' | 'video'; width?: number; height?: number; thumbnailUrl?: string; durationSec?: number }[];
  caption?: string;
  location?: string;
  hashtags?: string[];
  visibility: 'public' | 'followers';
  stats?: { likes?: number; comments?: number; shares?: number; saves?: number };
  viewer?: { liked?: boolean; saved?: boolean };
  shareUrl?: string | null;
  /** S4 */
  editedAt?: Iso | null;
  createdAt: Iso;
};
export type CommentDto = { id: Id; postId: Id; parentId?: Id | null; author: PostDto['author']; text: string; likes: number; replies: number; liked: boolean; createdAt: Iso };
/** M2: `lastMessage` is a preview `{text, senderId, at, attachmentKind}`. */
export type ConversationDto = {
  id: Id;
  participant: Partial<PublicUserDto> & { name?: string; online?: boolean; lastSeenAt?: Iso };
  lastMessage?: (Partial<MessageDto> & { at?: Iso; attachmentKind?: 'image' | 'video' | 'file' }) | null;
  unread: number;
  updatedAt: Iso;
};
export type MessageAttachmentDto = {
  kind: 'image' | 'video' | 'file' | (string & {});
  url: string;
  name?: string;
  size?: number;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSec?: number;
};
export type MessageDto = {
  id: Id;
  conversationId: Id;
  senderId: Id;
  text?: string;
  /** S1: up to 10 per message. Read this; fall back to `attachment` only for old messages. */
  attachments?: MessageAttachmentDto[];
  /** @deprecated first item of `attachments`. */
  attachment?: MessageAttachmentDto | null;
  clientId?: string;
  readAt?: Iso | null;
  createdAt: Iso;
};
export type NotificationDto = { id: Id; type: string; title: string; body: string; data?: Record<string, string>; imageUrl?: string; read: boolean; readAt?: Iso; createdAt: Iso };
/** T5: `author` is `null` for anonymous reviews (you still see your own). */
export type ReviewDto = { id: Id; eventId: Id; organizationId: Id; rating: number; text?: string; anonymous?: boolean; author?: { id?: Id; name?: string; avatar?: string } | null; edited: boolean; hidden: boolean; createdAt: Iso; updatedAt: Iso };
export type ReviewSummaryDto = { avg: number | null; count: number; distribution: Record<string, number> };
export type ReportTarget = 'post' | 'comment' | 'user' | 'event';
export type ReportReceiptDto = { receiptId: Id; targetType: ReportTarget; targetId: Id; reason: string; status: 'open' | 'resolved'; outcome?: string; submittedAt: Iso; resolvedAt?: Iso };
export type NotificationPreferencesDto = Schema<'NotificationPreferencesDto'>;
export type NotificationTypeInfoDto = Schema<'NotificationTypeInfoDto'>;
export type ComparisonDto = Schema<'ComparisonDto'>;
export type OrganizationAnalyticsDto = Schema<'OrganizationAnalyticsDto'>;
export type EventAnalyticsDto = Schema<'EventAnalyticsDto'>;
export type OrganizationDashboardDto = Schema<'OrganizationDashboardDto'>;
export type PaymentsConfigDto = Schema<'PaymentsConfigDto'>;
export type AttendeeDto = Schema<'AttendeeDto'>;
export type AttendeesHiddenDto = Schema<'AttendeesHiddenDto'>;
export type RecordRepaymentDto = Schema<'RecordRepaymentDto'>;
export type WaitlistEntryDto = { id: Id; eventId: Id; userId: Id; ticketTypeId?: Id; qty: number; position: number; status: string; offeredAt?: Iso; offerExpiresAt?: Iso; createdAt: Iso; /** Host list only. */ user?: { id: Id; name: string; avatar?: string; email?: string } };

// ---------- Media ----------
export type MediaPurpose =
  | 'avatar'
  | 'avatar_poster'
  | 'cover'
  | 'event_cover'
  | 'event_flyer'
  | 'event_gallery'
  | 'post_media'
  | 'org_logo'
  | 'org_cover'
  | 'chat_attachment'
  | 'checkout_upload'
  | 'verification_document'
  | 'team_photo'
  | (string & {});
export type PresignDto = { uploadUrl: string; headers: Record<string, string>; key: string; publicUrl: string; expiresInSeconds: number };
