import { findUser } from '@/data/mock';
import { useAuthStore, type ChatConversation } from '@/store';

/** Name / avatar of the other person: embedded by the API, looked up in mock data otherwise. */
export function participantOf(c: ChatConversation) {
  if (c.participant) {
    return { id: c.participantId, displayName: c.participant.name, firstName: c.participant.firstName ?? c.participant.name.split(' ')[0], avatar: c.participant.avatar, online: c.participant.online };
  }
  const u = findUser(c.participantId);
  return { id: u.id, displayName: u.displayName, firstName: u.firstName, avatar: u.avatar, online: undefined as boolean | undefined };
}

/** "4:21pm" */
export function shortClock(date: Date | string) {
  const d = typeof date === 'string' ? new Date(date) : date;
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m}${ampm}`;
}

export function isSameDay(a: Date | string, b: Date | string) {
  const x = typeof a === 'string' ? new Date(a) : a;
  const y = typeof b === 'string' ? new Date(b) : b;
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/**
 * Messages tab of the current role's tab group. The tab route is named `inbox` because
 * `/messages` is the standalone (pushed) conversation list.
 */
export function inboxPath() {
  const role = useAuthStore.getState().role;
  return role === 'organizer' ? '/(organizer)/(tabs)/inbox' : '/(guest)/(tabs)/inbox';
}
