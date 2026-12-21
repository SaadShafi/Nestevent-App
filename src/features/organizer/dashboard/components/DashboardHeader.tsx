import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { toDollars } from '@/api';
import { GradientHeader } from '@/components/GradientHeader';
import { HeaderGlassButton, HomeHeaderBar } from '@/components/HomeHeaderBar';
import { useAppDrawer } from '@/components/navigation/AppDrawer';
import { FigmaIcon } from '@/components/icons/FigmaIcon';
import { Icon, StatCard } from '@/components/ui';
import { LocationSheet } from '@/features/home/components/LocationSheet';
import { tabPath } from '@/features/home/utils';
import { useMyEvents } from '@/features/organizer/hooks';
import { formatCompact, formatCurrency } from '@/lib/format';
import { useAuthStore } from '@/store';
import { colors } from '@/theme';

import { StatIcon } from '../../components/StatsRow';
import { useRemoteDashboard } from '../useRemoteDashboard';

/** Orange gradient header: white logo, location, "+" / search actions (chat lives in the Messages tab) and the three glass stat tiles. */
export function DashboardHeader() {
  const router = useRouter();
  const locationLabel = useAuthStore((s) => s.locationLabel);
  const events = useMyEvents();
  const [locationOpen, setLocationOpen] = useState(false);
  const { openDrawer } = useAppDrawer();
  const remote = useRemoteDashboard();
  const totals = remote.data?.totals;

  const stats = useMemo(() => {
    // API mode: organization totals from GET /organizations/:orgId/dashboard.
    if (remote.enabled) {
      return {
        events: formatCompact(totals?.events ?? 0),
        tickets: formatCompact(totals?.ticketsSold ?? 0),
        earnings: formatCurrency(toDollars(totals?.revenue), { compact: true }),
      };
    }
    const tickets = events.reduce((n, e) => n + (e.stats?.ticketsSold ?? 0), 0);
    const earnings = events.reduce((n, e) => n + (e.stats?.revenue ?? 0), 0);
    return {
      events: formatCompact(events.length),
      tickets: formatCompact(tickets),
      earnings: formatCurrency(earnings, { compact: true }),
    };
  }, [events, remote.enabled, totals]);

  return (
    <GradientHeader>
      <HomeHeaderBar
        caption="Your location"
        location={locationLabel}
        onLogoPress={openDrawer}
        onLocationPress={() => setLocationOpen(true)}
        right={
          <>
            <HeaderGlassButton
              // Figma Organizer "(+)" opens the Create sheet: Post / Verified event post / Create Event / Create Organizer.
              onPress={() => router.push('/create-post')}
              accessibilityLabel="Create">
              <Icon name="add" size={24} color={colors.white} />
            </HeaderGlassButton>
            <HeaderGlassButton onPress={() => router.push(tabPath('search'))} accessibilityLabel="Search">
              <FigmaIcon name="search" size={21} color={colors.white} />
            </HeaderGlassButton>
          </>
        }
      />

      <View style={styles.stats}>
        <StatCard
          variant="glass"
          value={stats.events}
          label="Events"
          icon={
            <StatIcon circle>
              <Icon name="calendar-outline" size={13} color={colors.primary} />
            </StatIcon>
          }
        />
        <StatCard
          variant="glass"
          value={stats.tickets}
          label="Tickets Sold"
          icon={
            <StatIcon circle>
              <Icon name="ticket-outline" size={13} color={colors.primary} />
            </StatIcon>
          }
        />
        <StatCard
          variant="glass"
          value={stats.earnings}
          label="Earnings"
          icon={
            <StatIcon circle>
              <Icon name="logo-usd" size={13} color={colors.primary} />
            </StatIcon>
          }
        />
      </View>

      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
    </GradientHeader>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 10, marginTop: 18 },
});
