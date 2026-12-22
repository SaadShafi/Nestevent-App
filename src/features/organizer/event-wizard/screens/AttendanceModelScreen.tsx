import { useRouter } from 'expo-router';

import { Button, Header, MCIcon, OptionCard, Screen } from '@/components/ui';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { WizardHeading } from '../../shared/WizardHeading';
import { useDraftSave } from '../useDraftSave';

const TICKETED_DESC = 'Sell paid or free tickets. Guests get a QR ticket that you scan at the door.';
const RSVP_DESC = 'Guests reserve a free spot. You approve and track the guest list.';

/** Attendance Model — Ticketed vs RSVP. */
export function AttendanceModelScreen() {
  const router = useRouter();
  const attendance = useOrganizerStore((s) => s.draft.attendance);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const { saving, saveThen } = useDraftSave();

  const next = () => {
    void saveThen(() => router.push(attendance === 'ticketed' ? '/organizer/create-event/ticket-types' : '/organizer/create-event/guest-list'), { setup: false });
  };

  return (
    <Screen scroll footer={<Button title="Save & Continue" variant="white" loading={saving} onPress={next} />}>
      <Header left="back" />
      <WizardHeading title="Attendance Model" subtitle="Choose Ticketed or RSVP" />
      <OptionCard
        title="Ticketed Event"
        description={TICKETED_DESC}
        icon={<MCIcon name="ticket-confirmation" size={34} color={colors.primary} />}
        selected={attendance === 'ticketed'}
        onPress={() => setDraft({ attendance: 'ticketed' })}
      />
      <OptionCard
        title="RSVP Event"
        description={RSVP_DESC}
        icon={<MCIcon name="calendar-heart" size={34} color={colors.primary} />}
        selected={attendance === 'rsvp'}
        onPress={() => setDraft({ attendance: 'rsvp' })}
      />
    </Screen>
  );
}

export default AttendanceModelScreen;
