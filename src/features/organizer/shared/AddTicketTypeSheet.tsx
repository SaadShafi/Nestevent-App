import { BottomSheet, ListRow } from '@/components/ui';
import { haptic } from '@/lib/haptics';

import { TICKET_PRESETS, type TicketPresetKey } from './utils';

type Props = {
  visible: boolean;
  onClose: () => void;
  onPick: (preset: TicketPresetKey) => void;
};

/** "+ Add ticket type" → quick presets (General Admission, VIP, Early Bird, Table…) that prefill the form. */
export function AddTicketTypeSheet({ visible, onClose, onPick }: Props) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Add ticket type" scroll>
      {TICKET_PRESETS.map((p) => (
        <ListRow
          key={p.key}
          title={p.label}
          subtitle={p.subtitle}
          icon={p.icon}
          chevron
          onPress={() => {
            haptic.light();
            onClose();
            // Let the sheet's Modal finish dismissing before pushing the form.
            setTimeout(() => onPick(p.key), 250);
          }}
        />
      ))}
    </BottomSheet>
  );
}
