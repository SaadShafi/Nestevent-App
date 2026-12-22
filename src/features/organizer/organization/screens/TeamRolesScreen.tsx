import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { errorMessage } from '@/api';
import { AppText, Button, Header, Screen, useToast } from '@/components/ui';
import { avatar } from '@/data/images';
import { haptic } from '@/lib/haptics';
import { useAuthStore, useOrganizerStore } from '@/store';

import { roleDescription } from '../../shared/RoleSelect';
import { TeamMemberCard } from '../../shared/TeamMemberCard';
import { emptyMemberForm, hasErrors, TeamMemberForm, validateMemberForm, memberFieldErrors, type TeamMemberFormErrors, type TeamMemberFormValue } from '../../shared/TeamMemberForm';
import { WizardHeading } from '../../shared/WizardHeading';
import { isPendingInvite, teamWrites, useRemoteTeam } from '../useRemoteTeam';

/** Team & Roles — onboarding step after Create Organization. */
export function TeamRolesScreen() {
  const router = useRouter();
  const toast = useToast();
  const team = useOrganizerStore((s) => s.team);
  const remote = useRemoteTeam();
  const [busy, setBusy] = useState(false);
  const setOrganizationDone = useAuthStore((s) => s.setOrganizationDone);

  const [form, setForm] = useState<TeamMemberFormValue>(emptyMemberForm);
  const [errors, setErrors] = useState<TeamMemberFormErrors>({});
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

  const addMember = async () => {
    const err = validateMemberForm(form);
    setErrors(err);
    if (hasErrors(err)) {
      haptic.error();
      toast('Please fix the highlighted fields', 'error');
      return false;
    }
    setBusy(true);
    try {
      await teamWrites.add(form, {
        name: form.name.trim(),
        avatar: form.photo ?? avatar(30 + team.length),
        role: form.role,
        roleDescription: roleDescription(form.role),
        phone: form.phone ? `${form.countryCode} ${form.phone}` : '—',
        email: form.email.trim() || '—',
      });
    } catch (e) {
      haptic.error();
      const { fields, other } = memberFieldErrors(e, 'Could not add the team member');
      setErrors(fields);
      if (other) toast(other, 'error');
      return false;
    } finally {
      setBusy(false);
    }
    haptic.success();
    toast(remote.enabled ? `Invitation sent to ${form.email.trim()}` : `${form.name.trim()} added to your team`, 'success');
    setForm(emptyMemberForm());
    return true;
  };

  const finish = () => {
    setOrganizationDone(true);
    router.push('/organizer/organization-success');
  };

  const isDirty = () => !!(form.name.trim() || form.email.trim() || form.phone.trim() || form.photo);

  const saveAndContinue = async () => {
    // If the form has an unsaved member, add it first (blocked until it validates).
    if (isDirty() && !(await addMember())) return;
    finish();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save & Continue" variant="white" loading={busy} onPress={() => void saveAndContinue()} />}>
      <Header left="back" right={<Button title="Skip" variant="outlinePrimary" size="sm" fullWidth={false} onPress={finish} />} />
      <WizardHeading title="Team & Roles" subtitle="Point of contact and team assignment." />

      <TeamMemberForm value={form} onChange={patch} errors={errors} submitLabel={remote.enabled ? '+ Invite team member' : '+ Add team member'} onSubmit={() => void addMember()} />

      <AppText variant="label" style={styles.listLabel}>
        Team list
      </AppText>
      {remote.error ? (
        <AppText variant="caption" secondary style={styles.empty}>
          {remote.error}
        </AppText>
      ) : null}
      {team.length === 0 ? (
        <AppText secondary style={styles.empty}>
          {remote.enabled && remote.loading ? 'Loading team…' : 'No team members yet. Add a point of contact above.'}
        </AppText>
      ) : (
        team.map((m) => (
          <TeamMemberCard
            key={m.id}
            member={isPendingInvite(m) ? { ...m, role: `${m.role} · Invite pending` as typeof m.role } : m}
            onPress={() => router.push({ pathname: '/organizer/team/add', params: { id: m.id } })}
            onDelete={() => {
              haptic.medium();
              teamWrites.remove(m).catch((e) => toast(errorMessage(e, 'Could not remove the team member'), 'error'));
            }}
          />
        ))
      )}
    </Screen>
  );
}

export default TeamRolesScreen;

const styles = StyleSheet.create({
  listLabel: { marginBottom: 10 },
  empty: { marginBottom: 16 },
});
