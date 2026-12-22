import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/api';
import { myTeamInvitesRemote } from '@/api/ext/organizerBusiness';
import { EventCard } from '@/components/EventCard';
import { AppText, Button, ConfirmDialog, EmptyState, Icon, Screen, SegmentTabs, useToast } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { useMyEvents, useMyOrganizations } from '@/features/organizer/hooks';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, layout, radius } from '@/theme';

import { AnalyticsTab } from '../components/AnalyticsTab';
import { DoorManagerEvents } from '../../door-manager/components/DoorManagerEvents';
import { DashboardHeader } from '../components/DashboardHeader';
import { MarketingHubTab } from '../components/MarketingHubTab';
import { CreateOrganizationTile, OrganizationTile } from '../components/OrganizationTile';
import { TeamCard } from '../components/TeamCard';
import { useRemoteSync } from '../../marketing/useRemoteList';
import { teamWrites, useRemoteTeam } from '../../organization/useRemoteTeam';
import { useRemoteDashboard } from '../useRemoteDashboard';

type Tab = 'events' | 'organizations' | 'team' | 'analytics' | 'marketing';

const TABS: { key: Tab; label: string }[] = [
  { key: 'events', label: 'Events' },
  { key: 'organizations', label: 'Organizations' },
  { key: 'team', label: 'Team' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'marketing', label: 'Marketing Hub' },
];

const isTab = (v: unknown): v is Tab => TABS.some((t) => t.key === v);

/** Organizer Home tab: gradient dashboard header + Events / Organizations / Team / Analytics / Marketing Hub. */
export function OrganizerHomeScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: string }>();

  const events = useMyEvents();
  const organizations = useMyOrganizations();
  const team = useOrganizerStore((s) => s.team);
  const doorMode = useOrganizerStore((s) => s.doorMode);

  const [tab, setTab] = useState<Tab>(isTab(params.tab) ? params.tab : 'events');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // API mode: dashboard totals + Door Manager roles on every focus; the team list on focus too.
  const dashboard = useRemoteDashboard(true);
  const remoteTeam = useRemoteTeam();
  // O4: pending invitations to join other teams (API mode).
  const invites = useRemoteSync(myTeamInvitesRemote, [], 'Could not load invitations');
  const inviteCount = invites.result?.length ?? 0;
  const inviteBanner = inviteCount ? (
    <Pressable onPress={() => router.push('/organizer/team/invitation')} style={({ pressed }) => [styles.invites, pressed && styles.pressed]} accessibilityRole="button">
      <Icon name="mail-unread-outline" size={20} color={colors.primary} />
      <AppText variant="label" style={styles.flex}>
        {inviteCount === 1 ? 'You have a team invitation' : `You have ${inviteCount} team invitations`}
      </AppText>
      <Icon name="chevron-forward" size={18} color={colors.text} />
    </Pressable>
  ) : null;

  useEffect(() => {
    if (isTab(params.tab)) setTab(params.tab);
  }, [params.tab]);

  const pendingDelete = team.find((m) => m.id === deleteId);

  // Completed events sit in their own "Past Events" section under the current ones (drafts stay current).
  const [currentEvents, pastEvents] = useMemo(() => {
    const current: EventItem[] = [];
    const past: EventItem[] = [];
    events.forEach((e) => (e.status !== 'draft' && isEventPast(e) ? past : current).push(e));
    return [current, past];
  }, [events]);

  const openEvent = (e: EventItem) => router.push(`/organizer/event/${e.id}`);

  // Door Manager mode: no earnings / stats — only the events this user scans tickets for.
  if (doorMode) {
    return (
      <Screen padded={false} withTabBar scroll edges={[]} header={<DashboardHeader />}>
        <View style={styles.body}>
          {inviteBanner}
          <DoorManagerEvents />
        </View>
      </Screen>
    );
  }

  return (
    <Screen padded={false} withTabBar scroll edges={[]} header={<DashboardHeader />}>

      <SegmentTabs variant="orange" scrollable items={TABS} value={tab} onChange={setTab} style={styles.tabs} />

      <View style={styles.body}>
        {inviteBanner}
        {dashboard.error && tab === 'events' ? (
          <AppText variant="caption" secondary style={styles.sectionTitle}>
            {dashboard.error}
          </AppText>
        ) : null}
        {tab === 'events' ? (
          events.length === 0 ? (
            <EmptyState icon="calendar-outline" title="No events yet" message="Tap + to create your first event." />
          ) : (
            <>
              {currentEvents.map((e) => (
                <EventCard key={e.id} event={e} favoritable={false} onPress={() => openEvent(e)} />
              ))}
              {pastEvents.length ? (
                <>
                  <AppText variant="h3" style={styles.sectionTitle}>
                    Past Events
                  </AppText>
                  {pastEvents.map((e) => (
                    <EventCard key={e.id} event={e} favoritable={false} onPress={() => openEvent(e)} />
                  ))}
                </>
              ) : null}
            </>
          )
        ) : null}

        {tab === 'organizations' ? (
          <>
            {organizations.map((o) => (
              <OrganizationTile
                key={o.id}
                org={o}
                onPress={() => router.push(`/organizer/organization/${o.id}`)}
                onEdit={() => router.push(`/organizer/create-organization?id=${o.id}`)}
              />
            ))}
            <CreateOrganizationTile onPress={() => router.push('/organizer/create-organization')} />
          </>
        ) : null}

        {tab === 'team' ? (
          <>
            {remoteTeam.error ? (
              <AppText variant="caption" secondary style={styles.sectionTitle}>
                {remoteTeam.error}
              </AppText>
            ) : null}
            {team.length === 0 ? (
              <EmptyState
                icon="people-outline"
                title={remoteTeam.enabled && remoteTeam.loading ? 'Loading team…' : 'No team members'}
                message="Add door managers and event managers."
              />
            ) : (
              team.map((m) => (
                <TeamCard
                  key={m.id}
                  member={m}
                  onEdit={() => router.push(`/organizer/team/add?id=${m.id}`)}
                  onDelete={() => setDeleteId(m.id)}
                />
              ))
            )}
            <Button
              title="Add team member"
              variant="outlinePrimary"
              left={<Icon name="add" size={20} color={colors.primary} />}
              onPress={() => router.push('/organizer/team/add')}
              style={styles.addTeam}
            />
          </>
        ) : null}

        {tab === 'analytics' ? <AnalyticsTab /> : null}
        {tab === 'marketing' ? <MarketingHubTab /> : null}
      </View>

      <ConfirmDialog
        visible={!!pendingDelete}
        onClose={() => setDeleteId(null)}
        title="Remove team member"
        message={pendingDelete ? `Remove ${pendingDelete.name} from your team? They will lose access to your events.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => {
          if (!pendingDelete) return;
          teamWrites.remove(pendingDelete).then(
            () => {
              haptic.success();
              toast('Team member removed', 'success');
            },
            (e) => toast(errorMessage(e, 'Could not remove the team member'), 'error'),
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: layout.screenPadding, paddingVertical: 16 },
  body: { paddingHorizontal: layout.screenPadding },
  addTeam: { marginTop: 4 },
  sectionTitle: { marginTop: 8, marginBottom: 12 },
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  invites: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginBottom: 14 },
});
