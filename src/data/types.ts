export type Role = 'guest' | 'organizer';

export type User = {
  id: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string;
  phone: string;
  avatar: string;
  cover?: string;
  bio: string;
  location: string;
  city?: string;
  country?: string;
  state?: string;
  zipcode?: string;
  role: Role;
  verified?: boolean;
  title?: string; // e.g. "Event Manager"
  rating?: number;
  posts: number;
  followers: number;
  following: number;
  socials: { instagram?: string; x?: string; youtube?: string; snapchat?: string };
  interests: string[];
  mutualFriends?: number;
  kind?: 'people' | 'promoter';
  /** API: public web link; missing/empty = hide Share. */
  shareUrl?: string;
};

export type Organization = {
  id: string;
  name: string;
  logo: string;
  cover: string;
  type: string; // Nightclub / Promoter / ...
  category: string; // Jazz, Rap...
  description: string;
  followers: number;
  rating: number;
  ratingCount: number;
  verified: boolean;
  categories: string[];
  email: string;
  phone: string;
  socials: { instagram?: string; x?: string; youtube?: string; snapchat?: string };
  country?: string;
  state?: string;
  city?: string;
  location?: string;
  zipcode?: string;
  ownerId: string;
  /** API: public web link; missing/empty = hide Share. */
  shareUrl?: string;
  /** API: the signed-in user's membership (O5). */
  myMembership?: { role: 'owner' | 'event_manager' | 'door_manager'; eventIds: string[]; canSellAtDoor: boolean };
};

export type TicketType = {
  id: string;
  name: string;
  price: number;
  quantity: number;
  sold: number;
  minPerOrder: number;
  maxPerOrder: number;
  ageRestriction?: string;
  description?: string;
  accessArea?: string;
  checkoutNote?: string;
  startTime?: string;
  endTime?: string;
  saleEnds?: string;
  isGuestList?: boolean;
  enabled: boolean;
  /** Posh-style advanced options, all optional so older data keeps working. */
  options?: TicketTypeOptions;
};

/** Gate a ticket type on another ticket type's sales (e.g. Door Price can't be bought until Tier 3 sells out). */
export type TicketLink = {
  ticketTypeId: string;
  mode: 'cant_buy_until' | 'hidden_until';
  condition: 'sells_out' | 'sales_end';
  /** Rule switched off on the Ticket Rules screen (kept, but not enforced). Missing = active. */
  active?: boolean;
};

/** When a ticket can be scanned (Ticket Validity). `duration` counts from the purchase time. */
export type TicketValidity = {
  mode: 'datetime' | 'date' | 'duration';
  from?: string; // ISO
  until?: string; // ISO
  durationHours?: number;
};

/** Event-level ticket group (Figma "Create Ticket Group" / "Manage Group"). */
export type TicketGroup = {
  id: string;
  name: string;
  description?: string;
  /** Hidden groups (and their tickets) are left off the event page and checkout. */
  visible: boolean;
  ticketTypeIds: string[];
};

export type DoorPayment = 'cash' | 'card' | 'both';

/** Door Sales (In-Person) settings for a live event. */
export type DoorSalesSettings = {
  enabled: boolean;
  /** Ticket types sellable at the door; empty = every ticket type. */
  ticketTypeIds: string[];
  payment: DoorPayment;
  issuance: 'qr' | 'printed';
};

export type TicketTypeOptions = {
  /** @deprecated Free-text group tags from the first ticket form; groups now live on the event (TicketGroup). */
  groups?: string[];
  /** "Popular" badge on the guest Tickets list. */
  popular?: boolean;
  validity?: TicketValidity;
  /** Organizer absorbs the service fee instead of passing it to the guest. */
  absorbFees?: boolean;
  /** Limit ticket sales period. */
  salesStart?: string; // ISO
  salesEnd?: string; // ISO
  /** @deprecated Use `validity`. Read through `ticketValidity()`. */
  validUntil?: string; // ISO
  /** Limit purchase quantity toggle; min/max live on minPerOrder/maxPerOrder. */
  limitQuantity?: boolean;
  link?: TicketLink;
  password?: string;
  hidden?: boolean;
  /** Keep visible but stop sales. Mirrors !enabled for older code paths. */
  disabled?: boolean;
  availableOnline?: boolean;
  availableInPerson?: boolean;
  allowTransfers?: boolean;
  requireApproval?: boolean;
  markedSoldOut?: boolean;
  waitlist?: boolean;
};

export type CustomFee = {
  id: string;
  name: string;
  type: 'fixed' | 'percentage';
  amount: number;
  /** Fixed fees only: charge per ticket instead of once per order (legacy; the Figma form charges per order). */
  perTicket: boolean;
  /** Switched off on the Custom Checkout Fees list. Missing = on. */
  enabled?: boolean;
  /** Ticket types the fee applies to; missing/empty = the entire event. */
  appliesTo?: string[];
};

export type CheckoutQuestionKind = 'text' | 'single' | 'multi' | 'file';

export type CheckoutQuestion = {
  id: string;
  kind: CheckoutQuestionKind;
  question: string;
  options: string[]; // single / multi only
  required: boolean;
};

/** Event-level checkout setup (Posh "Custom fees / Checkout questions / Confirmation / Terms"). */
export type CheckoutSettings = {
  customFees: CustomFee[];
  questions: CheckoutQuestion[];
  confirmationMessage: string;
  termsOfService: string;
};

export type EventVisibility = 'public' | 'private' | 'invite' | 'password';
export type AttendanceModel = 'ticketed' | 'rsvp';
export type EventStatus = 'live' | 'draft' | 'past';

export type EventItem = {
  id: string;
  title: string;
  subtitle?: string; // lineup e.g. "Eminem, Dr. Dre..."
  category: string; // Music, Jazz, Rap
  /** API taxonomy key behind `category` (send this, show `category`). */
  categoryKey?: string;
  /** API mode: the server's raw status (`cancelled`, `suspended`, `pending_review`…). */
  serverStatus?: string;
  genre?: string;
  cover: string;
  /** API mode: the server's flyer ('' = none), so editing doesn't mistake the cover for the flyer. */
  flyer?: string;
  gallery: string[];
  organizationId: string;
  description: string;
  startDate: string; // ISO
  endDate: string;
  venueName: string;
  address: string;
  city: string;
  country: string;
  state?: string;
  zipcode?: string;
  coords: { latitude: number; longitude: number };
  priceFrom: number;
  attendees: number;
  attendeeAvatars: string[];
  ticketTypes: TicketType[];
  ticketGroups?: TicketGroup[];
  doorSales?: DoorSalesSettings;
  /** Ticket Validity switch — per-ticket validity rules are only enforced while on. */
  validityEnabled?: boolean;
  /** RSVPs already taken on the guest list (excluding the current user's own RSVP). */
  rsvpCount?: number;
  /** Invite-Only events: users invited from "Invite Guests". */
  invitedUserIds?: string[];
  visibility: EventVisibility;
  password?: string;
  attendance: AttendanceModel;
  showAttendeesPublic: boolean;
  guestList: {
    enabled: boolean;
    capacity: number;
    eligibility: string;
    contactCapture: string;
    marketingConsent: string;
  };
  /** 'past' is also derived from endDate — use isEventPast() rather than reading this directly. */
  status: EventStatus;
  checkout?: CheckoutSettings;
  boosted?: boolean;
  /** Submitted for admin review (server status `pending_review`, E2): listed with drafts, shown as "In review". */
  inReview?: boolean;
  stats?: { revenue: number; ticketsSold: number; pageVisits: number };
  /** API: public web link; missing/empty = hide Share. */
  shareUrl?: string;
  /** API (E1, detail only): guest-list places left; 0 = Full. */
  guestListRemaining?: number | null;
  /** API (K3): event-level waitlist switch (default on). */
  waitlistEnabled?: boolean;
  /** API (E3): the viewer's own state on this event. */
  viewer?: { favorited: boolean; hasTicket: boolean; invited: boolean; rsvpOrderId?: string | null; orderIds: string[]; waitlist?: { id: string; status: string; position: number; offerExpiresAt?: string } };
};

export type CartLine = { ticketTypeId: string; qty: number };

export type DeliveryAddress = {
  id: string;
  fullName: string;
  phone: string;
  country: string;
  state?: string;
  city: string;
  location: string;
  zipcode: string;
  label: 'Home' | 'Office';
  isDefault: boolean;
};

export type PaymentMethod = {
  id: string;
  brand: 'mastercard' | 'visa' | 'paypal' | 'stripe' | 'applepay' | 'googlepay';
  label: string;
  last4?: string;
  fee?: string;
};

export type Ticket = {
  id: string;
  orderId: string;
  eventId: string;
  ticketTypeId: string;
  ticketTypeName: string;
  holderName: string;
  holderAvatar?: string;
  qty: number;
  cost: number;
  qrValue: string;
  scanned: boolean;
  scannedAt?: string;
  purchasedAt: string;
  complimentary?: boolean;
  /** Sold in person at the door (Door Sales). */
  doorSale?: { payment: 'cash' | 'card' };
};

export type Order = {
  id: string;
  eventId: string;
  buyerId: string;
  buyerName: string;
  buyerAvatar: string;
  lines: { ticketTypeId: string; ticketTypeName: string; qty: number; price: number }[];
  subtotal: number;
  tax: number;
  total: number;
  createdAt: string;
  status: 'pending' | 'paid' | 'refund_requested' | 'refunded' | 'declined' | 'cancelled';
  /** Human label for the server's 8 order statuses (E12), e.g. "Awaiting payment", "Partially refunded". */
  statusLabel?: string;
  /** Free RSVP (cancelled with POST /orders/:id/cancel) vs. a paid purchase (refund request). */
  source?: 'purchase' | 'rsvp' | 'complimentary' | 'door';
  refundReason?: string;
  /** Optional free text from "Add Details" on Request Refund. */
  refundDetails?: string;
  refundRequestedAt?: string;
  /** Service + custom fees charged on top of the subtotal. */
  fees?: number;
  /** Checkout question id → answer (text, selected option(s) or uploaded file name). */
  answers?: Record<string, unknown>;
  termsAccepted?: boolean;
  /** Contains a ticket type that requires organizer approval. */
  needsApproval?: boolean;
  ticketIds: string[];
};

export type MediaKind = 'image' | 'video';

export type Post = {
  id: string;
  authorId: string;
  /** Set when an organizer posts on behalf of one of their organizations. */
  organizationId?: string;
  /** Parallel to media; missing entries are images. */
  mediaKinds?: MediaKind[];
  eventId?: string; // verified event post
  media: string[];
  caption: string;
  location?: string;
  isPublic: boolean;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  createdAt: string;
  likedByMe?: boolean;
  savedByMe?: boolean;
  editedAt?: string;
  /** API: public web link; missing/empty = hide Share. */
  shareUrl?: string;
};

export type Review = {
  id: string;
  eventId: string;
  authorId: string; // 'me' or user id
  rating: number; // 1-5
  text: string;
  anonymous: boolean;
  createdAt: string;
};

export type Comment = {
  id: string;
  postId: string;
  authorId: string;
  text: string;
  likes: number;
  likedByMe?: boolean;
  createdAt: string;
  replies?: Comment[];
};

export type Conversation = {
  id: string;
  participantId: string;
  lastMessage: string;
  lastAt: string;
  unread: number;
  typing?: boolean;
};

export type Attachment = {
  kind: 'image' | 'video' | 'file';
  uri: string;
  name?: string;
  size?: number;
  mimeType?: string;
  width?: number;
  height?: number;
};

export type Message = {
  id: string;
  conversationId: string;
  senderId: string; // 'me' or user id
  text: string;
  at: string;
  read: boolean;
  /** @deprecated Single attachment of older messages; read through `messageAttachments()`. */
  attachment?: Attachment;
  /** Photos / videos / files sent together (shown as a WhatsApp-style group). */
  attachments?: Attachment[];
};

export type Notification = {
  id: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
};

/** A guest's RSVP to an RSVP event (Confirm RSVP sheet). */
export type RsvpEntry = { email: string; phone: string; marketingOptIn: boolean; at: string };

/** Invitation to join another organizer's team (Figma "Team Invitation"). */
export type TeamInvite = {
  id: string;
  inviterName: string;
  organizationId: string;
  role: 'Door Manager' | 'Event Manager';
  /** Events the invitee manages at the door once accepted. */
  eventIds: string[];
  at: string;
  status: 'pending' | 'accepted' | 'declined';
};

export type TeamMember = {
  id: string;
  name: string;
  avatar: string;
  role: 'Event Manager' | 'Door Manager';
  roleDescription: string;
  phone: string;
  email: string;
  eventId?: string;
};

export type PromoCode = {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  value: number;
  appliesTo: string;
  usageLimit: number;
  perUserLimit: number;
  starts: string;
  expires: string;
  uses: number;
  revenue: number;
  discounts: number;
  conversion: number;
  eligible: string;
  active: boolean;
  eventId?: string;
};

/** Where a tracking link will be shared — external channels only (on-platform traffic is already attributed). */
export type TrackingSource =
  | 'instagram'
  | 'tiktok'
  | 'snapchat'
  | 'facebook'
  | 'x'
  | 'youtube'
  | 'email'
  | 'sms'
  | 'website'
  | 'influencer'
  | 'qr'
  | 'other';

/** Tracking links always belong to one event and point at that event's page. */
export type TrackingLink = {
  id: string;
  name: string; // e.g. "Instagram Story"
  source: TrackingSource;
  eventId: string;
  url: string;
  createdAt: string;
  lastActivityAt?: string;
  clicks: number;
  sales: number; // tickets sold through the link
  revenue: number;
  conversion: number; // %
};

export type SmsBlast = {
  id: string;
  title: string;
  message: string;
  sentAt: string;
  status: 'active' | 'completed' | 'rejected';
  audience: string;
  scope: string;
  consentFilter: string;
  recipients: number;
};

export type Boost = {
  id: string;
  eventId: string;
  duration: string;
  budget: number;
  start: string;
  status: 'active' | 'boosted' | 'rejected';
  createdAt: string;
};

export type BankAccount = { id: string; holder: string; number: string; bankName?: string; routing?: string; isDefault: boolean };

export type Transaction = {
  id: string;
  name: string;
  avatar: string;
  role: string;
  amount: number; // signed
  at: string;
  status: 'completed' | 'pending';
};
