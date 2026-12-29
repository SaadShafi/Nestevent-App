import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BottomSheet, Icon, OptionCard } from '@/components/ui';
import { useHasOrganization } from '@/features/organizer/organization/hasOrganization';
import { useAuthStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { OrganizationContinue, usePostableOrganizations } from '../components/SelectOrganization';
import { useCreatePostStore, type CreatePostMode } from '../store/createPost.store';

/**
 * "Create Post" chooser sheet rendered inside a transparent modal route. Everyone also gets
 * Create Event — or Create Organization when they don't have an organization yet (an event needs one); organizers
 * with an organization also get Create Organizer. Organizers then pick which
 * organization the post belongs to ("Select Organization") unless one was preselected via
 * `?organizationId=` (organization page "+ Create Post").
 */
export function CreatePostSheetScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ organizationId?: string }>();
  const reset = useCreatePostStore((s) => s.reset);
  const myOrgs = usePostableOrganizations();
  const canPickOrg = myOrgs.length > 0;
  const [visible, setVisible] = useState(true);
  const [step, setStep] = useState<'mode' | 'org'>('mode');
  const [selected, setSelected] = useState<CreatePostMode>('post');
  // Figma preselects the organizer's (first) organization; "Post as yourself" stays one tap away.
  const [orgId, setOrgId] = useState<string | null>(params.organizationId ?? myOrgs[0]?.id ?? null);
  const [next, setNext] = useState<CreatePostMode | null>(null);
  const isOrganizer = useAuthStore((s) => s.role) === 'organizer';
  const hasOrganization = useHasOrganization();
  /** Organizer-only options leave the post flow entirely (Create Event / Create Organizer). */
  const [nextRoute, setNextRoute] = useState<'/organizer/create-event' | '/organizer/create-organization' | null>(null);

  useEffect(() => {
    if (!nextRoute) return;
    const t = setTimeout(() => router.replace(nextRoute), 60);
    return () => clearTimeout(t);
  }, [nextRoute, router]);

  const openRoute = (route: NonNullable<typeof nextRoute>) => {
    if (next || nextRoute) return;
    if (route === '/organizer/create-event') useOrganizerStore.getState().resetDraft();
    setVisible(false);
    setNextRoute(route);
  };

  // Navigate only once the sheet's Modal is gone: replacing this route while the Modal is still
  // presented swallows the navigation, which made the options need more than one tap.
  useEffect(() => {
    if (!next) return;
    const t = setTimeout(() => router.replace(next === 'post' ? '/create-post/upload' : '/create-post/verified-event'), 60);
    return () => clearTimeout(t);
  }, [next, router]);

  const close = () => {
    setVisible(false);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const go = (mode: CreatePostMode, organizationId: string | null) => {
    reset({ mode, organizationId: canPickOrg ? organizationId : null });
    setVisible(false);
    setNext(mode);
  };

  const choose = (mode: CreatePostMode) => {
    if (next) return;
    setSelected(mode);
    if (canPickOrg && !params.organizationId) setStep('org');
    else go(mode, orgId);
  };

  return (
    <View style={styles.root}>
      <BottomSheet
        visible={visible}
        onClose={close}
        title={step === 'mode' ? (isOrganizer ? 'Create' : 'Create Post') : 'Select Organization'}
        handle={false}>
        {step === 'mode' ? (
          <>
            <OptionCard
              compact
              filled
              title="Post"
              icon={<Icon name="image-outline" size={22} color={colors.white} />}
              checkColor={colors.success}
              selected={selected === 'post'}
              onPress={() => choose('post')}
            />
            <OptionCard
              compact
              filled
              title="Create verified event post"
              icon={<Icon name="bar-chart-outline" size={22} color={colors.white} />}
              checkColor={colors.success}
              selected={selected === 'verified'}
              onPress={() => choose('verified')}
            />
            {hasOrganization ? (
              <OptionCard
                compact
                filled
                title="Create Event"
                icon={<Icon name="calendar-outline" size={22} color={colors.white} />}
                onPress={() => openRoute('/organizer/create-event')}
              />
            ) : (
              // No organization yet: an event needs one, so this entry sets that up first.
              <OptionCard
                compact
                filled
                title="Create Organization"
                icon={<Icon name="business-outline" size={22} color={colors.white} />}
                onPress={() => openRoute('/organizer/create-organization')}
              />
            )}
            {isOrganizer && hasOrganization ? (
              <OptionCard
                compact
                filled
                title="Create Organizer"
                icon={<Icon name="business-outline" size={22} color={colors.white} />}
                onPress={() => openRoute('/organizer/create-organization')}
              />
            ) : null}
          </>
        ) : (
          <OrganizationContinue
            value={orgId}
            onChange={setOrgId}
            onContinue={() => !next && go(selected, orgId)}
          />
        )}
      </BottomSheet>
    </View>
  );
}

export default CreatePostSheetScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
});
