/**
 * Server-side form validation (API mode): the app sends forms as typed, and the API's VALIDATION_ERROR details are
 * turned into readable per-field messages by `serverFieldErrors` / `parseFieldMessage` / `errorMessage`.
 * Unit checks on the parser, then real 400s from the backend for the main forms.
 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { ApiError, errorMessage, parseFieldMessage, serverFieldErrors } from '@/api/errors';
import { authApi } from '@/api/services/auth';
import { marketingApi, organizationsApi, teamApi } from '@/api/services/organizations';
import { usersApi } from '@/api/services/users';
import { saveTokens } from '@/api/session';

import { HOST, signIn } from './helpers';

const validationError = (details: string[]) => new ApiError({ code: 'VALIDATION_ERROR', message: 'Validation failed', status: 400, details });

/** The rejected promise's error (fails the test when the call succeeds). */
async function rejection(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ApiError, `expected an ApiError, got ${String(e)}`);
    return e;
  }
  assert.fail('expected the call to be rejected');
}

describe('parseFieldMessage / serverFieldErrors (unit)', () => {
  test('class-validator messages become readable field messages', () => {
    assert.deepEqual(parseFieldMessage('firstName must be longer than or equal to 2 characters'), { path: 'firstName', message: 'First name must be at least 2 characters' });
    assert.deepEqual(parseFieldMessage('email must be an email'), { path: 'email', message: 'Email must be a valid email address' });
    assert.deepEqual(parseFieldMessage('location.city should not be empty'), { path: 'location.city', message: 'City is required' });
    assert.deepEqual(parseFieldMessage('ticketTypes.0.quantity must not be less than 1'), { path: 'ticketTypes.0.quantity', message: 'Quantity must be at least 1' });
    assert.deepEqual(parseFieldMessage('socials.x must be a URL address'), { path: 'socials.x', message: 'X must be a valid link' });
    assert.equal(parseFieldMessage('Something unrelated'), null);
  });

  test('one message per field; specific rules win over "must be a string"', () => {
    const { fields, other } = serverFieldErrors(
      validationError(['firstName must be a string', 'firstName must be longer than or equal to 2 characters', 'email must be an email']),
    );
    assert.deepEqual(fields, { firstName: 'First name must be at least 2 characters', email: 'Email must be a valid email address' });
    assert.equal(other, undefined);
  });

  test('map renames server paths; unknown fields go to `other` (never dropped)', () => {
    const { fields, other } = serverFieldErrors(
      validationError(['startsAt must be a valid ISO 8601 date string', 'title should not be empty']),
      { startsAt: 'starts' },
      undefined,
      ['starts'] as const,
    );
    assert.deepEqual(fields, { starts: 'Starts at must be a valid date' });
    assert.equal(other, 'Title is required');
  });

  test('WEAK_PASSWORD lands on the password field; other errors become `other`', () => {
    const weak = new ApiError({ code: 'WEAK_PASSWORD', message: 'Weak', status: 400, details: { failures: ['Add a symbol'] } });
    assert.deepEqual(serverFieldErrors(weak).fields, { password: 'Add a symbol' });
    const conflict = new ApiError({ code: 'EMAIL_TAKEN', message: 'This email is already registered', status: 409 });
    assert.deepEqual(serverFieldErrors(conflict), { fields: {}, other: 'This email is already registered' });
  });

  test('errorMessage (toasts) shows readable messages too', () => {
    assert.equal(errorMessage(validationError(['ticketTypes.0.name should not be empty'])), 'Name is required');
  });
});

describe('real server validation (forms send as typed)', () => {
  before(async () => {
    await saveTokens(null);
  });

  test('Login: empty form → email + password messages under the fields', async () => {
    const e = await rejection(authApi.login('', ''));
    const { fields } = serverFieldErrors(e, {}, undefined, ['email', 'password'] as const);
    assert.ok(fields.email, 'email message');
    assert.ok(fields.password, 'password message');
  });

  test('Register: every bad field is reported in one response', async () => {
    const e = await rejection(authApi.register({ firstName: '1', lastName: '', email: 'nope', password: 'short', phone: '+1' }));
    const { fields } = serverFieldErrors(e, {}, undefined, ['firstName', 'lastName', 'email', 'phone', 'password'] as const);
    for (const k of ['firstName', 'lastName', 'email', 'phone'] as const) assert.ok(fields[k], `${k} message`);
    assert.match(fields.firstName!, /First name must be at least 2 characters/);
  });

  test('Forgot password: invalid phone → message for the phone field', async () => {
    const e = await rejection(authApi.forgotPassword({ phone: 'abc' }));
    const { fields, other } = serverFieldErrors(e, {}, undefined, ['phone'] as const);
    assert.ok(fields.phone ?? other);
  });

  test('Edit profile / profile setup: PATCH /users/me field messages', async () => {
    await signIn(HOST);
    const e = await rejection(usersApi.updateMe({ firstName: 'x', socials: { x: 'not a url' } }));
    const { fields, other } = serverFieldErrors(e, {}, undefined, ['firstName', 'x'] as const);
    assert.ok(fields.firstName, 'first name message');
    assert.ok(fields.x ?? other, 'social link message');
  });

  test('Create organization: empty name / type / bad email', async () => {
    await signIn(HOST);
    const e = await rejection(organizationsApi.create({ name: '', type: '', email: 'bad' } as never));
    const { fields } = serverFieldErrors(e, { typeKey: 'type' }, undefined, ['name', 'type', 'email', 'phone'] as const);
    assert.ok(fields.name, 'name message');
    assert.ok(fields.email || fields.type, 'email or type message');
  });

  test('Team invite: bad email / role → field messages', async () => {
    await signIn(HOST);
    const [org] = (await organizationsApi.mine()).filter((o) => o.myMembership?.role === 'owner' || o.myRole === 'owner');
    assert.ok(org, 'host owns an organization (seed)');
    const e = await rejection(teamApi.invite(org.id, { email: 'not-an-email', name: '', role: 'nope' } as never));
    const { fields, other } = serverFieldErrors(e, {}, undefined, ['name', 'email', 'phone', 'role'] as const);
    assert.ok(fields.email ?? fields.role ?? other);
  });

  test('Promo code: too-short code + bad numbers → field messages', async () => {
    await signIn(HOST);
    const [org] = (await organizationsApi.mine()).filter((o) => o.myMembership?.role === 'owner' || o.myRole === 'owner');
    const e = await rejection(marketingApi.createPromo(org!.id, { code: 'AB', discountType: 'percentage', value: -5 } as never));
    const { fields, other } = serverFieldErrors(e, { startsAt: 'starts', expiresAt: 'expires' }, undefined, ['code', 'value', 'starts', 'expires'] as const);
    assert.ok(fields.code ?? fields.value ?? other, JSON.stringify({ fields, other }));
  });
});
