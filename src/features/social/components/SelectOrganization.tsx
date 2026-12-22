import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api';
import { AppText, Avatar, BottomSheet, Button, Icon, Select, type SelectOption } from '@/components/ui';
import type { Post } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useAuthStore, useEventsStore } from '@/store';
import { colors } from '@/theme';

const ME = '__me__';

type FieldProps = {
  /** Organization id, or null to post as yourself. */
  value: string | null;
  onChange: (organizationId: string | null) => void;
};

/**
 * "Select Organization" dropdown + selected chip (Figma org-select-organization): the organizer's
 * organizations plus a "Post as yourself" option. Clearing the chip falls back to posting as yourself.
 */
export function OrganizationField({ value, onChange }: FieldProps) {
  const orgs = usePostableOrganizations();
  const user = useAuthStore((s) => s.user);
  const org = orgs.find((o) => o.id === value);
  const options: SelectOption[] = [{ value: ME, label: 'Post as yourself', description: user.displayName }, ...orgs.map((o) => ({ value: o.id, label: o.name }))];

  return (
    <View>
      <Select
        options={options}
        value={org ? org.id : ME}
        onChange={(v) => {
          haptic.selection();
          onChange(v === ME ? null : v);
        }}
        sheetTitle="Select Organization"
        placeholder="Select organization"
      />
      <View style={styles.chip}>
        {org ? (
          <Image source={{ uri: org.logo }} style={styles.logo} contentFit="cover" />
        ) : (
          <Avatar uri={user.avatar} size={40} />
        )}
        <AppText variant="h3" numberOfLines={1} style={styles.chipName}>
          {org ? org.name : `${user.displayName} (you)`}
        </AppText>
        {org ? (
          <Pressable onPress={() => onChange(null)} hitSlop={8} style={styles.clear} accessibilityLabel="Post as yourself instead">
            <Icon name="close" size={12} color={colors.black} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type SheetProps = {
  visible: boolean;
  value: string | null;
  onClose: () => void;
  onContinue: (organizationId: string | null) => void;
};

/** Bottom sheet wrapper around OrganizationField with a white Continue button. */
export function SelectOrganizationSheet({ visible, value, onClose, onContinue }: SheetProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (visible) setDraft(value);
  }, [visible, value]);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Select Organization" handle={false}>
      <OrganizationContinue value={draft} onChange={setDraft} onContinue={() => onContinue(draft)} />
    </BottomSheet>
  );
}

/** Sheet body (field + Continue), also embedded in the Create Post chooser's second step. */
export function OrganizationContinue({ value, onChange, onContinue }: FieldProps & { onContinue: () => void }) {
  return (
    <View>
      <OrganizationField value={value} onChange={onChange} />
      <Button title="Continue" variant="white" onPress={onContinue} style={styles.continue} />
    </View>
  );
}

/** Organizations the organizer can post as: ones they own, plus (S1, API) ones where they are an Event Manager. */
export function usePostableOrganizations() {
  const isOrganizer = useAuthStore((s) => s.role === 'organizer');
  const organizations = useEventsStore((s) => s.organizations);
  return useMemo(() => {
    if (!isOrganizer) return [];
    return organizations.filter((o) => o.ownerId === 'me' || (API_ENABLED && (o.myMembership?.role === 'owner' || o.myMembership?.role === 'event_manager')));
  }, [isOrganizer, organizations]);
}

/** My own posts, and (S1, API: the organization is the author) posts made as an organization I can post for. */
export function useCanManagePost() {
  const orgs = usePostableOrganizations();
  return (post: Pick<Post, 'authorId' | 'organizationId'>) => post.authorId === 'me' || (API_ENABLED && orgs.some((o) => o.id === post.authorId));
}

/** Whether the current user can publish posts under an organization. */
export function useCanPostAsOrganization() {
  return usePostableOrganizations().length > 0;
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, marginBottom: 8 },
  logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceHigh },
  chipName: { flexShrink: 1 },
  clear: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  continue: { marginTop: 40 },
});
