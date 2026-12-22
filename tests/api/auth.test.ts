/**
 * Accounts: contract, register → email + phone verification (4-digit dev codes), login, sessions (X16),
 * password policy and the forgot-password flow — through the app's own `authApi` / `usersApi`.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { mapUser } from '@/api/mappers';
import { authApi } from '@/api/services/auth';
import { metaApi } from '@/api/services/platform';
import { usersApi } from '@/api/services/users';
import { saveTokens } from '@/api/session';

import { HOST, rejectsWith, testPhone, unique, withRateLimitRetry } from './helpers';

const email = `${unique()}@example.com`;
const phone = testPhone();
const password = 'NestQa!2026pass';
const newPassword = 'NestQa!2026changed';

describe('client contract', () => {
  test('A1: user codes are 4 digits and display labels are served', async () => {
    const c = await metaApi.contract();
    assert.equal(c.otpLength.user, 4);
    assert.ok(c.labels?.deletionBlockers?.owns_published_events, 'deletion blocker labels');
    assert.ok(c.labels?.walletTransactionTypes?.['order.capture'], 'wallet type labels');
    assert.ok(c.labels?.refundReasons?.cannot_attend, 'T3 refund reason labels');
    assert.ok('share' in c, 'E5 share config');
  });

  test('L3: payments config is typed and Apple Pay is listed only with a merchant id', async () => {
    const p = await metaApi.paymentsConfig();
    assert.equal(typeof p.enabled, 'boolean');
    assert.equal(typeof p.savedCards, 'boolean');
    if (!p.applePayMerchantId) assert.ok(!p.wallets.includes('apple_pay'));
  });
});

describe('register → verify → sign in', () => {
  let emailCode = '';

  test('register requires a strong password (WEAK_PASSWORD)', async () => {
    await rejectsWith(authApi.register({ firstName: 'Nest', lastName: 'QA', email, password: 'short', phone }), 'VALIDATION_ERROR');
  });

  test('register returns tokens, verification flags and a 4-digit devCode (B3)', async () => {
    const r = await authApi.register({ firstName: 'Nest', lastName: 'QA', email, password, phone });
    assert.ok(r.tokens.accessToken);
    assert.equal(r.emailVerificationRequired, true);
    assert.equal(r.phoneVerificationRequired, true);
    assert.equal(typeof r.termsAcceptanceRequired, 'boolean');
    // A4: the Terms gate — accept the current version before anything else (as the app's gate screen does).
    if (r.termsAcceptanceRequired) await authApi.acceptTerms(r.currentTermsVersion!);
    assert.equal((await authApi.terms()).acceptanceRequired, false);
    const devCode = (r as typeof r & { devCode?: string }).devCode;
    assert.match(devCode ?? '', /^\d{4}$/, 'devCode outside production');
    emailCode = devCode!;
  });

  test('verify email with the dev code', async () => {
    const r = await authApi.verifyEmail(email, emailCode);
    assert.equal(r.ok, true);
  });

  test('verify phone with send-otp / verify-otp (purpose link)', async () => {
    const sent = await authApi.sendPhoneOtp(phone, 'link');
    assert.equal(sent.codeLength, 4);
    assert.match(sent.devCode ?? '', /^\d{4}$/);
    await authApi.verifyPhoneOtp(phone, sent.devCode!, 'link');
    const me = await usersApi.me();
    assert.equal(me.emailVerified, true);
    assert.equal(me.phoneVerified, true);
    assert.equal(mapUser(me).email, email);
  });

  test('wrong password → INVALID_CREDENTIALS', async () => {
    await saveTokens(null);
    await rejectsWith(authApi.login(email, 'Wrong!Password123'), 'INVALID_CREDENTIALS', 401);
  });

  test('X16: sessions carry deviceName and logout-others keeps this session', async () => {
    await withRateLimitRetry(() => authApi.login(email, password));
    await withRateLimitRetry(() => authApi.login(email, password)); // a second session to revoke
    const sessions = await authApi.sessions();
    assert.ok(sessions.length >= 2);
    assert.ok(sessions.some((s) => s.current && s.deviceName === 'API test runner'), 'X-Device-Name is stored');
    const r = await authApi.logoutOthers();
    assert.ok(r.revoked >= 1);
    const after = await authApi.sessions();
    assert.equal(after.length, 1);
    assert.equal(after[0].current, true);
  });

  test('forgot password → verify code → reset → sign in with the new password', async () => {
    await saveTokens(null);
    const sent = await authApi.forgotPassword({ email });
    assert.match(sent.devCode ?? '', /^\d{4}$/);
    const { resetToken } = await authApi.verifyResetCode({ email }, sent.devCode!);
    await authApi.resetPassword(resetToken, newPassword);
    await rejectsWith(authApi.login(email, password), 'INVALID_CREDENTIALS');
    const r = await withRateLimitRetry(() => authApi.login(email, newPassword));
    assert.equal(r.user.email, email);
  });
});

describe('seeded host', () => {
  test('login returns the terms gate fields', async () => {
    await saveTokens(null);
    const r = await withRateLimitRetry(() => authApi.login(HOST, 'Str0ngPassw0rd!'));
    assert.equal(typeof r.termsAcceptanceRequired, 'boolean');
    assert.ok('currentTermsVersion' in r);
  });
});
