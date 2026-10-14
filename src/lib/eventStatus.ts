import type { EventItem } from '@/data/types';

/**
 * An event is past once it has ended, whatever its stored status says — completed events move out of
 * upcoming lists automatically instead of waiting for an organizer to flip the status.
 */
export function isEventPast(event: Pick<EventItem, 'status' | 'endDate'>, now: number = Date.now()) {
  return event.status === 'past' || new Date(event.endDate).getTime() < now;
}

/** Live (published) and not yet ended. */
export function isEventUpcoming(event: Pick<EventItem, 'status' | 'endDate'>, now: number = Date.now()) {
  return event.status === 'live' && !isEventPast(event, now);
}
