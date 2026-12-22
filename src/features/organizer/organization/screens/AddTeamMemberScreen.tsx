import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/api';
import type { OrgTeamMember } from '@/api/ext/organizerBusiness';
import { AppText, Button, Header, ListRow, Screen, Toggle, useToast } from '@/components/ui';
import { avatar } from '@/data/images';
import { useMyEvents } from '@/features/organizer/hooks';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { roleDescription } from '../../shared/RoleSelect';
import { TeamMemberCard } from '../../shared/TeamMemberCard';
import { emptyMemberForm, hasErrors, TeamMemberForm, validateMemberForm, memberFieldErrors, type TeamMemberFormErrors, type TeamMemberFormValue } from '../../shared/TeamMemberForm';
import { isPendingInvite, teamWrites, useRemoteTeam } from '../useRemoteTeam';

/** Add New Team & Roles — add or edit (?id=) a team member. */
export function AddTeamMemberScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const team = useOrganizerStore((s) => s.team);
  const remote = useRemoteTeam();
  const [busy, setBusy] = useState(false);
  const events = useMyEvents();
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: e.title })), [events]);

  const editing = team.find((m) => m.id === id);
  const [form, setForm] = useState<TeamMemberFormValue>(() =>
    editing
      ? {
          photo: editing.avatar,
          name: editing.name,
          email: editing.email === '—' ? '' : editing.email,
          phone: editing.phone.replace(/^\+\d+\s/, '').replace(/^\+1(?=\d{10}$)/, ''),
          countryCode: '+1',
          role: editing.role,
          eventId: editing.eventId ?? null,
        }
      : emptyMemberForm(),
  );
  const [errors, setErrors] = useState<TeamMemberFormErrors>({});
  // API only: Door Managers / Event Managers may also sell tickets at the door.
  const [canSellAtDoor, setCanSellAtDoor] = useState(() => !!(editing as OrgTeamMember | undefined)?.canSellAtDoor);
  const patch = (p: Partial<TeamMemberFormValue>) => {
    setForm((f) => ({ ...f, ...p }));
    setErrors((e) => {
      const next = { ...e };
      (Object.keys(p) as (keyof TeamMemberFormValue)[]).forEach((k) => {
        if (k in next) delete next[k as keyof TeamMemberFormErrors];
      });
      return next;
    });
  };

  const submit = async () => {
    const err = validateMemberForm(form);
    setErrors(err);
    if (hasErrors(err)) {
      haptic.error();
      toast('Please fix the highlighted fields', 'error');
      return false;
    }
    const base = {
      name: form.name.trim(),
      avatar: form.photo ?? editing?.avatar ?? avatar(30 + team.length),
      role: form.role,
      roleDescription: roleDescription(form.role),
      phone: form.phone ? `${form.countryCode} ${form.phone}` : '—',
      email: form.email.trim() || '—',
      eventId: form.eventId ?? undefined,
    };
    setBusy(true);
    try {
      if (editing) await teamWrites.update(editing, form, { ...base, id: editing.id }, { canSellAtDoor });
      else await teamWrites.add(form, base, { canSellAtDoor });
    } catch (e) {
      haptic.error();
      const { fields, other } = memberFieldErrors(e, 'Could not save the team member');
      setErrors(fields);
      if (other) toast(other, 'error');
      return false;
    } finally {
      setBusy(false);
    }
    haptic.success();
    if (editing) {
      toast('Team member updated', 'success');
      router.back();
      return true;
    }
    toast(remote.enabled ? `Invitation sent to ${base.email}` : `${base.name} added to your team`, 'success');
    setForm(emptyMemberForm());
    setCanSellAtDoor(false);
    return true;
  };

  const resend = async (m: OrgTeamMember) => {
    try {
      await teamWrites.resend(m);
      haptic.success();
      toast(`Invitation re-sent to ${m.email}`, 'success');
    } catch (e) {
      toast(errorMessage(e, 'Could not resend the invitation'), 'error');
    }
  };

  const isDirty = () => !!(form.name.trim() || form.email.trim() || form.phone.trim() || form.photo);

  const saveAndContinue = async () => {
    if (editing) {
      await submit();
      return;
    }
    if (isDirty() && !(await submit())) return;
    router.back();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save & Continue" variant="white" loading={busy} onPress={() => void saveAndContinue()} />}>
      <Header title={editing ? 'Edit Team Member' : 'Add New Team & Roles'} />
      <TeamMemberForm
        photoFirst
        value={form}
        onChange={patch}
        errors={errors}
        events={eventOptions}
        submitLabel={editing ? 'Update team member' : remote.enabled ? '+ Invite team member' : '+ Add team member'}
        onSubmit={() => void submit()}
      />
      {remote.enabled ? (
        <ListRow
          title="Can sell at the door"
          subtitle="Allow cash / card door sales for their events"
          right={<Toggle value={canSellAtDoor} onValueChange={(v) => (haptic.selection(), setCanSellAtDoor(v))} />}
          style={styles.toggle}
        />
      ) : null}
      {remote.error ? (
        <AppText variant="caption" secondary style={styles.empty}>
          {remote.error}
        </AppText>
      ) : null}

      <AppText variant="label" style={styles.listLabel}>
        Team List
      </AppText>
      {team.length === 0 ? (
        <AppText secondary style={styles.empty}>
          {remote.enabled && remote.loading ? 'Loading team…' : 'No team members yet.'}
        </AppText>
      ) : (
        team.map((m) => {
          const invite = isPendingInvite(m);
          return (
            <View key={m.id}>
              <TeamMemberCard
                member={invite ? { ...m, role: `${m.role} · Invite pending` as typeof m.role } : m}
                onPress={m.id === id || invite ? undefined : () => router.setParams({ id: m.id })}
                onDelete={() => {
                  haptic.medium();
                  teamWrites
                    .remove(m)
                    .then(() => {
                      if (invite) toast('Invitation revoked', 'success');
                      if (m.id === id) router.back();
                    })
                    .catch((e) => toast(errorMessage(e, 'Could not remove the team member'), 'error'));
                }}
              />
              {invite ? (
                <Pressable onPress={() => void resend(m)} hitSlop={8} style={styles.resend} accessibilityRole="button">
                  <AppText variant="captionMedium" color={colors.primary}>
                    Resend invitation
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          );
        })
      )}
    </Screen>
  );
}

export default AddTeamMemberScreen;

const styles = StyleSheet.create({
  listLabel: { marginBottom: 10 },
  empty: { marginBottom: 16 },
  toggle: { marginBottom: 16 },
  resend: { alignSelf: 'flex-end', marginTop: -6, marginBottom: 12 },
});
