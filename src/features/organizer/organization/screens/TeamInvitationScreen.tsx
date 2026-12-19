import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, EmptyState, Header, Icon, NestLogo, Screen, useToast } from '@/components/ui';
import { tabPath } from '@/features/home/utils';
import { useOrganization } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

import { roleDescription } from '../../shared/RoleSelect';

/**
 * Figma "Team Invitation" (opened from Notifications). Accept → Door Manager mode and the Events tab with the
 * assigned events; Decline → back to Notifications.
 */
export function TeamInvitationScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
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
});
