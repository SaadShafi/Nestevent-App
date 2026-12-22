import { api } from '../client';
import { getDeviceId, saveTokens } from '../session';
import type { AuthResultDto, CodeSentDto, MeDto, RegisterInput, SessionDto, TermsStatusDto, TokensDto } from '../types';

/** X16: shown in the Sessions list (`deviceName`). */
export const DEVICE_NAME_HEADER = 'X-Device-Name';

export type PhoneOtpPurpose = 'login' | 'register' | 'password_reset' | 'link';
/** `link` verifies the signed-in user's phone and needs the Bearer token; the others are public. */
const otpAuth = (purpose: PhoneOtpPurpose) => (purpose === 'link' ? {} : { auth: 'none' as const });

/** Persist tokens from any auth response and hand the result back. */
async function keep<T extends { tokens?: TokensDto }>(r: T): Promise<T> {
  if (r.tokens) await saveTokens(r.tokens);
  return r;
}

export const authApi = {
  register: async (body: RegisterInput) =>
    keep(await api.post<AuthResultDto>('/auth/register', body, { auth: 'none' })),
  verifyEmail: (email: string, code: string) => api.post<{ ok: true }>('/auth/verify-email', { email, code }, { auth: 'none' }),
  resendVerification: (email: string) => api.post<{ ok: boolean; cooldownSeconds: number; sent: boolean }>('/auth/resend-verification', { email }, { auth: 'none' }),
  login: async (email: string, password: string) =>
    keep(await api.post<AuthResultDto>('/auth/login', { email, password, deviceId: await getDeviceId() }, { auth: 'none' })),
  /** 503 GOOGLE_LOGIN_UNAVAILABLE until the backend sets GOOGLE_CLIENT_IDS; 401 INVALID_SOCIAL_TOKEN for another client's token. */
  socialGoogle: async (idToken: string, mode?: 'guest' | 'host') =>
    keep(await api.post<AuthResultDto>('/auth/social/google', { idToken, mode, deviceId: await getDeviceId() }, { auth: 'none' })),
  /** Apple sends the name only on the first sign-in — pass it then. 503 APPLE_LOGIN_UNAVAILABLE until APPLE_CLIENT_IDS is set. */
  socialApple: async (identityToken: string, mode?: 'guest' | 'host', name: { firstName?: string; lastName?: string } = {}) =>
    keep(await api.post<AuthResultDto>('/auth/social/apple', { identityToken, mode, ...name, deviceId: await getDeviceId() }, { auth: 'none' })),
  /** 409 PHONE_TAKEN when another account has verified the number. */
  sendPhoneOtp: (phone: string, purpose: PhoneOtpPurpose) => api.post<CodeSentDto>('/auth/phone/send-otp', { phone, purpose }, otpAuth(purpose)),
  /** login/register → tokens; password_reset → actionToken; link → the updated user (`phoneVerified: true`). */
  verifyPhoneOtp: async (phone: string, code: string, purpose: PhoneOtpPurpose, mode?: 'guest' | 'host') =>
    keep(
      await api.post<Partial<AuthResultDto> & { ok?: boolean; actionToken?: string }>(
        '/auth/phone/verify-otp',
        { phone, code, purpose, mode, deviceId: await getDeviceId() },
        otpAuth(purpose),
      ),
    ),
  /** AUTH-09 step 1 — same response whether or not the account exists. */
  forgotPassword: (target: { email?: string; phone?: string }) => api.post<CodeSentDto>('/auth/forgot-password', target, { auth: 'none' }),
  /** Step 2 — exchange the 4-digit code for a 10-minute single-use reset token. */
  verifyResetCode: (target: { email?: string; phone?: string }, code: string) =>
    api.post<{ resetToken: string; expiresInSeconds: number }>('/auth/password-reset/verify', { ...target, code }, { auth: 'none' }),
  /** Step 3 — signs out every session. */
  resetPassword: (resetToken: string, newPassword: string) => api.post<{ ok: true }>('/auth/reset-password', { resetToken, newPassword }, { auth: 'none' }),
  changePassword: (currentPassword: string, newPassword: string) => api.post<{ ok: true }>('/auth/change-password', { currentPassword, newPassword }),
  me: () => api.get<MeDto>('/auth/me'),
  terms: () => api.get<TermsStatusDto>('/auth/terms'),
  acceptTerms: (version: number) => api.post<TermsStatusDto>('/auth/terms/accept', { version }),
  declineTerms: async () => {
    await api.post('/auth/terms/decline');
    await saveTokens(null);
  },
  logout: async (refreshToken?: string) => {
    try {
      await api.post('/auth/logout', refreshToken ? { refreshToken } : {});
    } finally {
      await saveTokens(null);
    }
  },
  logoutAll: () => api.post('/auth/logout-all'),
  /** X16: signs out every other session, keeps this one. */
  logoutOthers: () => api.post<{ ok: boolean; revoked: number }>('/auth/logout-others'),
  /** Link Google / Apple to the signed-in account (Settings → Linked accounts). */
  linkGoogle: (idToken: string) => api.post<MeDto>('/auth/social/google/link', { idToken }),
  linkApple: (identityToken: string, name: { firstName?: string; lastName?: string } = {}) => api.post<MeDto>('/auth/social/apple/link', { identityToken, ...name }),
  sessions: () => api.get<SessionDto[]>('/auth/sessions'),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`),
  cancelDeletion: async (body: { email?: string; phone?: string; password?: string; code?: string }) =>
    keep(await api.post<AuthResultDto>('/auth/account/deletion/cancel', body, { auth: 'none' })),
  sendCancelDeletionCode: (body: { email?: string; phone?: string }) => api.post<CodeSentDto>('/auth/account/deletion/cancel/send-code', body, { auth: 'none' }),
};
