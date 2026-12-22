import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, teamApi, type MyTeamInviteDto, type TeamInvitePreviewDto } from '@/api';
import { acceptTeamInviteRemote, declineTeamInviteRemote, myTeamInvitesRemote, refreshMyMemberships } from '@/api/ext/organizerBusiness';
import { AppText, Button, Card, EmptyState, Header, Icon, NestLogo, Screen, useToast } from '@/components/ui';
import { tabPath } from '@/features/home/utils';
import { useOrganization } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

import { roleDescription } from '../../shared/RoleSelect';

/**
 * Figma "Team Invitation" (opened from Notifications). Accept → Door Manager mode and the Events tab with the
 * assigned events; Decline → back to Notifications.
 *
 * API mode: `?token=` (emailed link) previews + accepts by token; otherwise the signed-in user's pending
 * invitations (O4), focused on `?inviteId=` (push `team_invite`) when given.
 */
export function TeamInvitationScreen() {
  const { id, token, inviteId } = useLocalSearchParams<{ id?: string; token?: string; inviteId?: string }>();
  const localInvite = useOrganizerStore((s) => s.teamInvites.find((i) => i.id === id));
  if (API_ENABLED && token) return <RemoteTeamInvitation token={token} />;
  if (API_ENABLED && !localInvite) return <MyTeamInvitations focusId={inviteId ?? id} />;
  return <LocalTeamInvitation id={id ?? ''} />;
}

const API_ROLE: Record<TeamInvitePreviewDto['role'], 'Door Manager' | 'Event Manager'> = { owner: 'Event Manager', event_manager: 'Event Manager', door_manager: 'Door Manager' };

/** After accepting: Door Managers land on their events in Door Manager mode, everyone else on the host Home. */
function useAfterAccept() {
  const router = useRouter();
  const setDoorMode = useOrganizerStore((s) => s.setDoorMode);
  return (role: string) => {
    if (role === 'door_manager') setDoorMode(true);
    if (router.canDismiss()) router.dismissAll();
    router.replace((role === 'door_manager' ? tabPath('events') : '/(organizer)/(tabs)/home') as never);
  };
}

/** O4: GET /users/me/team-invites → accept / decline by invite id. */
function MyTeamInvitations({ focusId }: { focusId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const afterAccept = useAfterAccept();
  const [invites, setInvites] = useState<MyTeamInviteDto[] | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    myTeamInvitesRemote().then(setInvites, (e) => setError(errorMessage(e, 'Could not load your invitations')));
  }, []);

  const respond = async (invite: MyTeamInviteDto, accept: boolean) => {
    setBusy(invite.id);
    try {
      if (accept) {
        const r = await acceptTeamInviteRemote(invite.id);
        haptic.success();
        toast(`You're now a ${API_ROLE[r.role]} for ${invite.organizationName}`, 'success');
        afterAccept(r.role);
        return;
      }
      await declineTeamInviteRemote(invite.id);
      haptic.light();
      toast('Invitation declined', 'info');
      const rest = (invites ?? []).filter((i) => i.id !== invite.id);
      setInvites(rest);
      if (!rest.length || invite.id === focusId) router.back();
    } catch (e) {
      // 404 / 410 when the invitation was revoked, expired or already answered.
      haptic.error();
      toast(errorMessage(e, accept ? 'Could not accept the invitation' : 'Could not decline the invitation'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const focused = invites?.find((i) => i.id === focusId) ?? (invites?.length === 1 ? invites[0] : undefined);

  if (focused) {
    const role = API_ROLE[focused.role];
    return (
      <InvitationLayout
        body={`${focused.invitedByName ?? 'The team'} invited you to join ${focused.organizationName} as a ${role}.`}
        role={role}
        footer={
          <View style={styles.actions}>
            <Button title="Decline" variant="white" style={styles.flex} disabled={!!busy} onPress={() => void respond(focused, false)} />
            <Button title="Accept Invite" style={styles.flex} loading={busy === focused.id} onPress={() => void respond(focused, true)} />
          </View>
        }
      />
    );
  }

  if (!invites?.length) {
    return (
      <Screen>
        <Header title="Team Invitations" />
        <EmptyState
          icon="mail-open-outline"
          title={error ? 'Invitations unavailable' : invites ? 'No pending invitations' : 'Loading invitations…'}
          message={error ?? (invites && focusId ? 'This invitation was already answered, withdrawn or has expired.' : undefined)}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Header title="Team Invitations" />
      {invites.map((inv) => {
        const role = API_ROLE[inv.role];
        return (
          <Card key={inv.id} style={styles.card}>
            <AppText variant="title">{inv.organizationName}</AppText>
            <AppText variant="caption" secondary>
              {role} · {roleDescription(role)}
              {inv.invitedByName ? `\nInvited by ${inv.invitedByName}` : ''}
            </AppText>
            <View style={[styles.actions, styles.cardActions]}>
              <Button title="Decline" variant="white" size="sm" style={styles.flex} disabled={!!busy} onPress={() => void respond(inv, false)} />
              <Button title="Accept" size="sm" style={styles.flex} loading={busy === inv.id} disabled={!!busy && busy !== inv.id} onPress={() => void respond(inv, true)} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

/** Accept via POST /team-invites/accept (signed in; the verified email must match the invite). */
function RemoteTeamInvitation({ token }: { token: string }) {
  const router = useRouter();
  const toast = useToast();
  const afterAccept = useAfterAccept();
  const [preview, setPreview] = useState<TeamInvitePreviewDto | null>(null);
  const [error, setError] = useState<string>();
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    teamApi.previewInvite(token).then(setPreview, (e) => setError(errorMessage(e, 'This invitation could not be loaded')));
  }, [token]);

  if (!preview) {
    return (
      <Screen>
        <Header />
        <EmptyState icon="mail-open-outline" title={error ? 'Invitation unavailable' : 'Loading invitation…'} message={error} />
      </Screen>
    );
  }

  const role = API_ROLE[preview.role];
  const accept = async () => {
    setAccepting(true);
    try {
      const r = await teamApi.acceptInvite(token);
      await refreshMyMemberships();
      haptic.success();
      toast(`You're now a ${role} for ${preview.organizationName}`, 'success');
      afterAccept(r.role);
    } catch (e) {
      // 410 INVITE_EXPIRED / INVITE_REVOKED, 403 when the signed-in email doesn't match.
      haptic.error();
      toast(errorMessage(e, 'Could not accept the invitation'), 'error');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <InvitationLayout
      body={`You've been invited to join ${preview.organizationName} as a ${role} (${preview.emailHint}).`}
      role={role}
      footer={
        preview.status === 'pending' ? (
          <View style={styles.actions}>
            <Button title="Not now" variant="white" style={styles.flex} onPress={() => router.back()} />
            <Button title="Accept Invite" style={styles.flex} loading={accepting} onPress={() => void accept()} />
          </View>
        ) : (
          <AppText center secondary style={styles.answered}>
            This invitation is {preview.status}.
          </AppText>
        )
      }
    />
  );
}

function InvitationLayout({ body, role, footer }: { body: string; role: 'Door Manager' | 'Event Manager'; footer: ReactNode }) {
  return (
    <View style={styles.root}>
      <LinearGradient pointerEvents="none" colors={['#050505', '#1A0C04', '#3A1505']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      <Screen backgroundColor="transparent" edges={['top', 'bottom']} footer={footer}>
        <Header />
        <View style={styles.center}>
          <NestLogo size={64} />
          <AppText center style={styles.title}>
            Team Invitation
          </AppText>
          <AppText center style={styles.body}>
            {body}
          </AppText>
          <View style={styles.role}>
            <View style={styles.roleIcon}>
              <Icon name="scan" size={20} color={colors.white} />
            </View>
            <View style={styles.flex}>
              <AppText variant="title">{role}</AppText>
              <AppText variant="caption" secondary>
                {roleDescription(role)}
              </AppText>
            </View>
          </View>
        </View>
      </Screen>
    </View>
  );
}

function LocalTeamInvitation({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const invite = useOrganizerStore((s) => s.teamInvites.find((i) => i.id === id));
  const respond = useOrganizerStore((s) => s.respondToInvite);
  const org = useOrganization(invite?.organizationId);

  if (!invite) {
    return (
      <Screen>
        <Header />
        <EmptyState icon="mail-open-outline" title="Invitation not found" message="This invitation may have been withdrawn." />
      </Screen>
    );
  }

  const orgName = org?.name ?? 'their team';
  const answered = invite.status !== 'pending';

  const accept = () => {
    respond(invite.id, true);
    haptic.success();
    toast(`You're now a ${invite.role} for ${orgName}`, 'success');
    router.dismissAll();
    router.replace(tabPath('events') as never);
  };

  const decline = () => {
    respond(invite.id, false);
    haptic.light();
    toast('Invitation declined', 'info');
    router.back();
  };

  return (
    <View style={styles.root}>
      {/* Behind the whole screen, footer included (Figma's warm glow reaches the bottom edge). */}
      <LinearGradient pointerEvents="none" colors={['#050505', '#1A0C04', '#3A1505']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
    <Screen
      backgroundColor="transparent"
      edges={['top', 'bottom']}
      footer={
        answered ? (
          <AppText center secondary style={styles.answered}>
            You {invite.status} this invitation.
          </AppText>
        ) : (
          <View style={styles.actions}>
            <Button title="Decline" variant="white" style={styles.flex} onPress={decline} />
            <Button title="Accept Invite" style={styles.flex} onPress={accept} />
          </View>
        )
      }>
      <Header />
      <View style={styles.center}>
        <NestLogo size={64} />
        <AppText center style={styles.title}>
          Team Invitation
        </AppText>
        <AppText center style={styles.body}>
          {invite.inviterName} invited you to join {orgName} as a {invite.role}.
        </AppText>
        <View style={styles.role}>
          <View style={styles.roleIcon}>
            <Icon name="scan" size={20} color={colors.white} />
          </View>
          <View style={styles.flex}>
            <AppText variant="title">{invite.role}</AppText>
            <AppText variant="caption" secondary>
              {roleDescription(invite.role)}
            </AppText>
          </View>
        </View>
      </View>
    </Screen>
    </View>
  );
}

export default TeamInvitationScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: '#050505' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 60 },
  title: { marginTop: 22, fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36 },
  body: { marginTop: 12, maxWidth: 250, fontFamily: fonts.light, fontSize: 14, lineHeight: 18, color: '#E3E0E0' },
  role: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 26,
    padding: 8,
    paddingRight: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  roleIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 12 },
  answered: { paddingVertical: 14 },
  card: { marginBottom: 12, gap: 4 },
  cardActions: { marginTop: 10 },
});
