import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { API_ENABLED, errorMessage } from '@/api';
import { inviteMemberRemote, removeMemberRemote, resendInviteRemote, syncTeam, updateMemberRemote, type OrgTeamMember } from '@/api/ext/organizerBusiness';
import type { TeamMember } from '@/data/types';
import { useOrganizerStore } from '@/store';

import type { TeamMemberFormValue } from '../shared/TeamMemberForm';

/** Loads the team (members + pending invites) on focus in API mode. No-op offline. */
export function useRemoteTeam(orgId?: string) {
  const [loading, setLoading] = useState(API_ENABLED);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!API_ENABLED) return;
    setLoading(true);
    try {
      await syncTeam(orgId);
      setError(undefined);
    } catch (e) {
      setError(errorMessage(e, 'Could not load your team'));
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { enabled: API_ENABLED, loading, error, reload };
}

const fullPhone = (f: TeamMemberFormValue) => (f.phone ? `${f.countryCode}${f.phone.replace(/\D/g, '')}` : undefined);

/**
 * Team writes for both modes. Offline they hit the local store (unchanged behaviour); in API mode they
 * invite / update / remove on the server and re-sync. Every call throws on failure — show `errorMessage(e)`.
 */
export const teamWrites = {
  async add(form: TeamMemberFormValue, local: Omit<TeamMember, 'id'>, extra: { canSellAtDoor?: boolean } = {}) {
    if (!API_ENABLED) {
      useOrganizerStore.getState().addTeamMember(local);
      return;
    }
    await inviteMemberRemote({
      name: form.name.trim(),
      email: form.email.trim(),
      phone: fullPhone(form),
      role: form.role,
      eventIds: form.eventId ? [form.eventId] : [],
      canSellAtDoor: extra.canSellAtDoor,
    });
  },
  async update(member: TeamMember, form: TeamMemberFormValue, local: TeamMember, extra: { canSellAtDoor?: boolean } = {}) {
    if (!API_ENABLED) {
      useOrganizerStore.getState().updateTeamMember(local);
      return;
    }
    await updateMemberRemote(member.id, {
      name: form.name.trim(),
      phone: fullPhone(form),
      role: form.role,
      eventIds: form.eventId ? [form.eventId] : [],
      canSellAtDoor: extra.canSellAtDoor,
    });
  },
  async remove(member: TeamMember) {
    if (!API_ENABLED) {
      useOrganizerStore.getState().removeTeamMember(member.id);
      return;
    }
    await removeMemberRemote(member as OrgTeamMember);
  },
  resend: (member: TeamMember) => resendInviteRemote(member.id),
};

export const isPendingInvite = (m: TeamMember) => (m as OrgTeamMember).kind === 'invite';
