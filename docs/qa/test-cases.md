# Nest Event — QA test cases (Guest + Organizer mobile apps)

Scope: every Guest and Organizer flow from the Figma file `70ujza5sWTRoJySAnpPPco` ("Nest Event App"), including the
Nov/Dec 2026 change requests. The app runs on mock data (no backend), so "saved" means saved on the device.

**How to read this**
- **Auto** = covered by an automated Maestro flow in [`.maestro/`](../../.maestro) (file name given). Run them with
  `maestro test .maestro` against the iOS simulator running the Nest dev build. Results: [test-report.md](test-report.md).
- **Manual** = needs a human (camera, system pickers, payments, swipe-to-confirm feel, push, etc.).
- Test data: RSVP event **Sunset Beach Social** (48/75 spots), password event **Secret Warehouse Rave** (password `1234`),
  ticketed showcase event **The Rolling Stones Live in Concert** (VIP Experience group, Door Price sold out, Tier 3 locked,
  Facility $5 + Service 3% fees, 4 checkout questions, terms), pending Door Manager invite from David Martinez (Cusler Sole).

---

## 1. Shared: launch, role, onboarding, auth

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| A-01 | Splash → Select Role | Fresh install, open app | NEST splash, then "Select Your Role" with Explore Event / Organizer cards and a "Get Started" slider | Auto `01_guest_onboarding.yaml` |
| A-02 | Pick role | Tap "I'm here to Explore Event", slide Get Started | Onboarding screen (Apple / Google / Login or Sign Up / Browse Event) | Auto `01_guest_onboarding.yaml` |
| A-03 | Browse without account | Onboarding → "Browse Event" | Guest Home in browse mode; buying a ticket asks to sign in | Auto `02_guest_browse.yaml` |
| A-04 | Social sign-in (guest) | Onboarding → Continue with Apple / Google | Lands on guest Home | Auto `01_guest_onboarding.yaml` |
| A-05 | Walkthrough | Onboarding → Login or Sign Up (first time) | 3 walkthrough slides; Skip / last slide → Login | Manual |
| A-06 | Login validation | Login with empty / invalid email, empty password | "Enter a valid email address", "Password is required" | Auto `03_login_validation.yaml` |
| A-07 | Login success | Valid email + any password → Login | Guest Home (or Organizer Home) | Manual |
| A-08 | Register | Sign up → Register → OTP (4 digits) → Choose Interests → Profile Setup → Permissions → Register Success → Home | Each step validates; ends on Home | Manual |
| A-09 | Forgot password | Login → Forgot Password → OTP → Set New Password → Login | Password rules enforced; returns to Login | Manual |
| A-10 | Organizer signup | Role Organizer → sign in → Create Organization → Team & Roles → Details → Organization Submitted | Org created; Home dashboard | Manual |
| A-11 | Keyboard never hides inputs | Focus the bottom-most field on OTP, Forgot Password, Request Refund (Add Details), Chat | Field and footer button stay above the keyboard | Manual (verified on iOS 26.1 sim) |
| A-12 | Social link toggles | Profile Setup / Edit Profile / Create Organization → Add Social Media | Toggles vertically centred on the right of each row | Manual |

## 2. Guest: discovery

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-D-01 | Home feed | Open Home | Browse mode / Top Organizer Events / Explore Event with genre chips | Auto `04_guest_discovery.yaml` |
| G-D-02 | Search tabs | Search → Events / Organizations / Users | Results per tab; recent searches shown | Auto `04_guest_discovery.yaml` |
| G-D-03 | Filter | Search → Filter → set price / date / distance → Apply | Filter Result list | Manual |
| G-D-04 | View Event (ticketed) | Open a ticketed event | Flyer, details, attendees, map, "Price … /Ticket" + Buy Ticket | Auto `05_guest_ticket_purchase.yaml` |
| G-D-05 | Organizer profile | Search → Organizations → open one | Follow, Message, Events / Posts tabs | Manual |

## 3. Guest: RSVP event (Figma G1–G5)

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-R-01 | RSVP bar | Open "Sunset Beach Social" | Footer "Guest List · 48/75 Spots left" + orange RSVP | Auto `06_guest_rsvp.yaml` |
| G-R-02 | Confirm RSVP sheet | Tap RSVP | Sheet: "Confirm RSVP", email + phone prefilled, marketing checkbox, Cancel / Confirm RSVP | Auto `06_guest_rsvp.yaml` |
| G-R-03 | Validation | Clear email → Confirm RSVP | "Enter a valid email" | Manual |
| G-R-04 | RSVP confirmed | Confirm RSVP | "RSVP confirmed! You're on the guest list for …"; back → event shows "You're going" + Cancel RSVP, spots 47/75 | Auto `06_guest_rsvp.yaml` |
| G-R-05 | Cancel RSVP | Cancel RSVP → "No, Keep It" | Still "You're going" | Auto `06_guest_rsvp.yaml` |
| G-R-06 | Cancel RSVP confirm | Cancel RSVP → "Yes, Cancel" | Back to "48/75 Spots left" + RSVP | Auto `06_guest_rsvp.yaml` |
| G-R-07 | Full event | Guest list capacity reached | Button shows "Full" and is disabled | Manual |

## 4. Guest: password-protected event (Figma G6)

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-P-01 | Locked | Open "Secret Warehouse Rave" | Page blurred; "Password Protected" card with Event Password, Cancel / Unlock Event | Auto `07_guest_password_event.yaml` |
| G-P-02 | Wrong password | Enter `0000` → Unlock Event | "Incorrect password", still locked | Auto `07_guest_password_event.yaml` |
| G-P-03 | Unlock | Enter `1234` → Unlock Event | Event details + Buy Ticket visible; stays unlocked on reopen | Auto `07_guest_password_event.yaml` |
| G-P-04 | Cancel | Cancel on the gate | Goes back | Manual |

## 5. Guest: ticket purchase (Tickets → Information → Payment → Confirmation)

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-T-01 | Tickets list | View Event → Buy Ticket | "Tickets": Door Price (Popular, Sold Out), Tier 3 (Locked) + rule note "Tier 3 tickets will be unlocked once Door Price tickets are sold out." | Auto `05_guest_ticket_purchase.yaml` |
| G-T-02 | Cart groups | Tap an available ticket | Cart, step 1 of 4; VIP Experience group with check rows + Tickets Quantity; Order Summary (Quantity / Tax fee / Ticket Price / Total Payment) | Auto `05_guest_ticket_purchase.yaml` |
| G-T-03 | Group selection | Check VIP Experience + VIP Plus, qty 2 | Both lines at qty 2, totals update | Manual |
| G-T-04 | Additional Information | Add To Cart | Step 2: Full Name, Gender tiles, genres checklist, Upload ID; required fields block Continue | Auto `05_guest_ticket_purchase.yaml` (validation) |
| G-T-05 | Checkout fees | Continue to Payment | Step 3: Your Order, Subtotal, Fees (Facility Fee (Fixed), Event Service Fee (3%), Platform Fee, Processing Fee), Total, promo, payment card | Manual (needs ID upload) |
| G-T-06 | Promo code | Enter NEST10 → Apply | 10% discount line; invalid code shows error | Manual |
| G-T-07 | Terms of Service | Place Order (first time) | "Event Terms of Service" screen → Accept & Continue → order placed | Manual |
| G-T-08 | Success | After order | Checkout Successfully; View Ticket → My Ticket; Back to Home → Home | Manual |
| G-T-09 | Delivery address | Checkout → Add Delivery Address | Address form saves and shows on checkout | Manual |

## 6. Guest: My Tickets, refund, reviews

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-M-01 | My Tickets | Tickets tab | Upcoming / Past tabs with purchased events | Auto `08_guest_refund.yaml` |
| G-M-02 | Ticket Order / My Ticket | Upcoming → event → Ticket Order → View Tickets | QR ticket, Share Via, Download QR | Manual |
| G-M-03 | Validity on ticket | Organizer turned on Ticket Validity with a rule | My Ticket shows Valid / Expired pill and Valid From / Until; expired banner | Manual |
| G-F-01 | Request Refund | Upcoming event → Request Refund | Reasons (first selected), Add Details 0/500, Continue | Auto `08_guest_refund.yaml` |
| G-F-02 | "Other" needs details | Pick "Other (please specify)" with empty details → Continue | Error toast "Tell us more about your request" | Manual |
| G-F-03 | Review Request | Continue | Reason + details, note, Submit Refund Request | Auto `08_guest_refund.yaml` |
| G-F-04 | Request Sent | Submit | "Refund Request Sent!", Order ID EVT-xxxxx, Ticket, Amount, Status "Under Review" | Auto `08_guest_refund.yaml` |
| G-F-05 | Back to Tickets | Back to my Tickets | Ticket Order with "Request Status · Under Review" | Auto `08_guest_refund.yaml` |
| G-F-06 | Request Status | Request Status / event "Refund Status" | Details + Under Review; after organizer approves → Approved (green), declines → Declined (red) | Manual (cross-role) |
| G-V-01 | Review past event | Past → event → Leave a Review | Write a review → Rating & Reviews | Manual |

## 7. Guest: social, messages, profile, settings

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| G-S-01 | Social feed | Social tab | For You / Following feed; event card "Get Tickets From $…" | Manual |
| G-S-02 | Comments | Open comments, reply, report | Comment added; report reasons sheet | Manual |
| G-S-03 | Create post | (+) → Post → media → caption → Post | "Post successfully!" | Manual |
| G-C-01 | Chat header | Messages → David Martinez | Header shows avatar + name + "Tap to view profile" | Auto `09_chat.yaml` |
| G-C-02 | Send text | Type message → send | Bubble appears; simulated reply | Auto `09_chat.yaml` |
| G-C-03 | Multiple photos | Attach → Photos & videos → pick several | Thumbnail strip with ✕ and "+ Add more"; max 10 | Manual (system picker) |
| G-C-04 | Grouped album | Send 2+ photos | 2×2 grid, "+N" on 4th tile when >4 | Manual |
| G-C-05 | Preview + swipe | Tap a photo in a group | Full-screen viewer at that photo, "n / N", swipe between photos | Manual |
| G-C-06 | Documents | Attach → Document | System file picker opens (multi-select); file rows in bubble | Manual |
| G-P-10 | Profile + friends | Profile → Edit Profile; Friends List tabs | Saves; Followers / Following / Requests (Accept / Decline) | Manual |
| G-ST-01 | Settings | Settings | Edit Profile, Change Password, Push toggle, Delete Account (password confirm) | Manual |

## 8. Organizer: dashboard, create menu, events

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| O-H-01 | Nav | Sign in as organizer | Tabs: Home · Social · Events · Tickets · Messages · Profile | Auto `10_organizer_home.yaml` |
| O-H-02 | Dashboard tabs | Home | Events / Organizations / Team / Analytics / Marketing Hub | Auto `10_organizer_home.yaml` |
| O-H-03 | Create sheet | Home (+) | "Create": Post, Create verified event post, Create Event, Create Organizer | Auto `10_organizer_home.yaml` |
| O-H-04 | Create Organizer | Create sheet → Create Organizer | Create Organization form | Manual |
| O-T-01 | Organizer buys tickets | Tickets tab / Search → event → Buy Ticket | Same purchase flow as guest; Back to Home → organizer Home | Manual |

## 9. Organizer: Create Event wizard

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| O-W-01 | Details | Create Event → fill name, org, description, dates, venue, location, Terms of Service → Next | Required fields validated | Manual |
| O-W-02 | Flyer | Upload flyer / AI Flyer → Save | Goes to Event Visibility | Manual |
| O-W-03 | Invite-Only | Visibility → Invite-Only on → Save & Continue | Invite Guests (search, Invite / Invited, Done) → Attendance Model | Auto `11_organizer_create_event.yaml` |
| O-W-04 | Password visibility | Password Protected on | Set Password screen; ≥ 4 chars | Manual |
| O-W-05 | Ticket Types + groups | Ticketed → Ticket Types → + Create Group → Save Group → Manage Group → + Add Ticket → Update Group | Group card with tickets and Visibility toggle | Manual |
| O-W-06 | Guest List → Rules → … | Save & Continue through Guest List, Ticket Rules, Confirmation Message, Custom Fees, Checkout Questions | Each screen per Figma; Add Rule / Add Fee / Add Question editors save | Manual |
| O-W-07 | Review → Publish → Boost → Submitted | Review → Publish event → confirm → Boost (pay or skip) | "Publish event?" dialog, Boost step, "Event Submitted" | Manual |
| O-W-08 | RSVP event | Attendance RSVP | Guest List → Review (ticket steps skipped) | Manual |
| O-W-09 | Edit live event | View Event → Edit → … → Review → Save changes | "Event Updated" | Manual |

## 10. Organizer: manage event

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| O-E-01 | View Event rows | Events → event | Rows: View Analytics, Tracking Links, Promo Code, Custom Checkout Fees, Checkout Questions, Confirmation Message, Door Sales (In-Person), Ticket Types, … | Auto `12_organizer_manage_event.yaml` |
| O-E-02 | Custom fees | Custom Checkout Fees | Facility / Event Service / Security fees with toggles; ⋮ Edit / Delete | Auto `12_organizer_manage_event.yaml` |
| O-E-03 | Checkout questions | Checkout Questions | 4 questions with Required / Optional pills | Auto `12_organizer_manage_event.yaml` |
| O-E-04 | Draft publish | Drafts → event → Publish event → Publish | Event goes live | Manual |
| O-E-05 | Delete event | Delete → confirm | Event removed | Manual |
| O-E-06 | Refund requests | Refund Requests → View Detail → Approve / Decline | Status updates (and guest sees Approved / Declined) | Manual |
| O-E-07 | Complimentary | Send Complimentary Tickets → choose type → send | Ticket Sent | Manual |
| O-E-08 | Ticket scanner | Ticket Scanner | Camera QR scanner; invalid / already scanned / expired messages | Manual (camera) |
| O-E-09 | Door Sales | Door Sales → enable → Save Settings → Dashboard → Sell Ticket (cash / card) | Ticket Issued with QR; door count increases | Manual |
| O-E-10 | Ticket Validity | Dashboard → Get Started → Ticket Validity → + Add Validity Rule | Rule listed; scanner rejects expired tickets | Manual |
| O-E-11 | Marketing | Tracking links, promo codes, SMS blast, boost | Create + list + detail screens | Manual |
| O-E-12 | Wallet | Settings → My Wallet / Bank Accounts | Deposit, Withdraw, Add Bank, Transactions | Manual |

## 11. Organizer: Team Invitation / Door Manager (Figma D1–D2)

| ID | Scenario | Steps | Expected | Type |
|---|---|---|---|---|
| O-D-01 | Invitation in Notifications | Notifications (organizer) | "Team Invitation" row: "David Martinez invited you to join Cusler Sole as a Door Manager" | Auto `13_door_manager.yaml` |
| O-D-02 | Invitation screen | Tap the row | NEST logo, "Team Invitation", role card "Door Manager · Guest list · Scanner", Decline / Accept Invite | Auto `13_door_manager.yaml` |
| O-D-03 | Accept | Accept Invite | Events tab in Door Manager mode: banner + assigned events only, no create button | Auto `13_door_manager.yaml` |
| O-D-04 | Door Manager view | Tap an assigned event | Read-only event + only "Ticket Scanner" | Auto `13_door_manager.yaml` |
| O-D-05 | Exit mode | Banner "Exit" or Settings → Door Manager Mode off | Normal organizer Home / Events | Auto `13_door_manager.yaml` |
| O-D-06 | Decline | Decline on a pending invite | Back to Notifications, row gone | Manual |
