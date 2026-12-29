import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, CLIENT_VALIDATION, serverFieldErrors } from '@/api';
import { orgTaxonomy, saveOrganizationRemote } from '@/api/ext/organizerBusiness';
import { pickImages, ProfilePhotoPicker, UploadDropzone } from '@/components/PhotoPicker';
import { SocialLinksEditor, type Socials } from '@/components/SocialLinksEditor';
import { AppText, Button, Chip, ConfirmDialog, CountrySelect, Header, Icon, Input, PhoneInput, Screen, Select, StateSelect, stateAfterCountryChange, useToast } from '@/components/ui';
import { AddCustomChip } from '@/features/auth/components/AddCustomChip';
import { IMG } from '@/data/images';
import { ORG_CATEGORIES, ORG_TYPES } from '@/data/mock';
import type { Organization } from '@/data/types';
import { uid } from '@/lib/format';
import { findCountry } from '@/lib/countries';
import { haptic } from '@/lib/haptics';
import { useOrganization } from '@/hooks/useEvent';
import { isEmail, isPhone, required } from '@/lib/validation';
import { useAuthStore, useEventsStore } from '@/store';
import { colors, radius } from '@/theme';

import { EventLocationPicker } from '../../shared/EventLocationPicker';
import { WizardHeading } from '../../shared/WizardHeading';
import { mergeOptions, useOrgCustomOptions } from '../customOptions.store';
import { hasOrganizationNow } from '../hasOrganization';

/**
 * Create Organization (organizer onboarding) — also edits an existing org via ?id=.
 *
 * Onboarding (the user has never created an organization) is reached from Settings → Become Organizer
 * (role still 'guest') or from sign-up as an organizer (role already 'organizer'). There is no Skip: an
 * organizer needs an organization. Backing out returns a Settings guest to Settings unchanged, and offers a
 * sign-up organizer to continue as a guest, so nobody is left as an organizer without an organization.
 */
export function CreateOrganizationScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useOrganization(id);
  const editing = !!existing;

  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const setRole = useAuthStore((s) => s.setRole);
  const setOrganizationDone = useAuthStore((s) => s.setOrganizationDone);
  const upsertOrganization = useEventsStore((s) => s.upsertOrganization);
  const customCategories = useOrgCustomOptions((s) => s.categories);
  const addCustomCategory = useOrgCustomOptions((s) => s.addCategory);

  // Fixed on mount: saving below creates the org, which must not flip the screen out of onboarding mode.
  const [onboarding] = useState(() => !editing && !hasOrganizationNow());
  // Stable id so coming back from Team & Roles and saving again updates the same org instead of duplicating it.
  const [orgId] = useState(() => existing?.id ?? uid('org'));
  // API mode: the server id once created (same reason — a second save PATCHes instead of creating again).
  const [remoteId, setRemoteId] = useState<string | null>(existing?.id ?? null);
  const [saving, setSaving] = useState(false);
  // API mode: org types / categories are taxonomy keys — show labels, send keys (422 INVALID_TAXONOMY otherwise).
  const [taxonomy, setTaxonomy] = useState<{ types: { key: string; label: string }[]; categories: { key: string; label: string }[] } | null>(null);
  const [taxonomyError, setTaxonomyError] = useState<string>();
  useEffect(() => {
    if (!API_ENABLED) return;
    orgTaxonomy().then(
      ([types, categories]) => setTaxonomy({ types, categories }),
      (e) => setTaxonomyError(errorMessage(e, 'Could not load organization types')),
    );
  }, []);
  const [confirmGuest, setConfirmGuest] = useState(false);

  const [cover, setCover] = useState<string | null>(existing?.cover ?? null);
  const [photo, setPhoto] = useState<string | null>(existing?.logo ?? null);
  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<string | null>(existing?.type ?? null);
  const [description, setDescription] = useState(existing?.description ?? '');
  const [categories, setCategories] = useState<string[]>(existing?.categories ?? (API_ENABLED ? [] : ['Promoter']));
  const [email, setEmail] = useState(existing?.email ?? '');
  // Stored phones are "+1 555 123 4567" (server: "+15551234567"); split the dial code back out so saving doesn't double it.
  const [phone, setPhone] = useState(() => splitPhone(existing?.phone).number);
  const [countryCode, setCountryCode] = useState(() => splitPhone(existing?.phone).code);
  const [socials, setSocials] = useState<Socials>(existing?.socials ?? {});
  const [country, setCountry] = useState(existing?.country ?? '');
  const [region, setRegion] = useState(existing?.state ?? '');
  const [city, setCity] = useState(existing?.city ?? '');
  const [location, setLocation] = useState(existing?.location ?? '');
  const [zipcode, setZipcode] = useState(existing?.zipcode ?? '');
  const [errors, setErrors] = useState<{ name?: string; type?: string; email?: string; phone?: string }>({});
  const clearError = (key: keyof typeof errors) => setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));

  const pickCover = async () => {
    haptic.light();
    const [uri] = await pickImages();
    if (uri) setCover(uri);
  };

  const toggleCategory = (c: string) =>
    setCategories((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  // O3: types come from the `org_type` list only (no custom type). Categories: built-in + this session's custom
  // entries + whatever the org being edited already uses. API mode: the server taxonomy (value = key, label = text).
  const typeOptions = API_ENABLED
    ? (taxonomy?.types ?? (type ? [{ key: type, label: type }] : [])).map((t) => ({ value: t.key, label: t.label }))
    : mergeOptions(ORG_TYPES, type ? [type] : []).map((t) => ({ value: t, label: t }));
  const categoryOptions = API_ENABLED ? (taxonomy?.categories.map((c) => c.key) ?? categories) : mergeOptions(ORG_CATEGORIES, customCategories, categories);
  const categoryLabel = (key: string) => taxonomy?.categories.find((c) => c.key === key)?.label ?? key;

  const addCategory = (v: string) => {
    const match = categoryOptions.find((c) => c.toLowerCase() === v.toLowerCase());
    if (!match) addCustomCategory(v);
    const value = match ?? v;
    setCategories((cur) => (cur.includes(value) ? cur : [...cur, value]));
  };

  const continueAsGuest = () => {
    setRole('guest');
    toast('You can become an organizer anytime from Settings', 'info');
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(guest)/(tabs)/home');
  };

  const onBack = () => {
    // Signed up as an organizer but no organization yet: leaving means continuing as a guest.
    if (onboarding && role === 'organizer' && !hasOrganizationNow()) {
      setConfirmGuest(true);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace(role === 'organizer' ? '/(organizer)/(tabs)/home' : '/(guest)/(tabs)/home');
  };

  const saveRemote = async () => {
    setSaving(true);
    try {
      const dto = await saveOrganizationRemote(remoteId, {
        name: name.trim(),
        typeKey: type ?? '',
        categoryKeys: categories,
        description: description.trim(),
        email: email.trim(),
        phone: phone ? `${countryCode}${phone.replace(/\D/g, '')}` : '',
        socials,
        location: { address: location, city, state: region.trim() || undefined, country, zipcode },
        logoUri: photo,
        coverUri: cover,
      });
      setRemoteId(dto.id);
      setOrganizationDone(true);
      haptic.success();
      if (editing) {
        toast('Organization updated', 'success');
        router.back();
        return;
      }
      router.push('/organizer/team-roles');
    } catch (e) {
      haptic.error();
      const { fields, other } = serverFieldErrors(e, { typeKey: 'type' }, 'Could not save the organization', ['name', 'type', 'email', 'phone'] as const);
      setErrors(fields);
      if (other) toast(other, 'error');
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    const next: typeof errors = {};
    // API mode: POST/PATCH /organizations validates; its messages are shown under the fields.
    if (CLIENT_VALIDATION) {
      if (!required(name)) next.name = 'Organization name is required';
      if (!type) next.type = 'Select an organization type';
      if (!required(email)) next.email = 'Email address is required';
      else if (!isEmail(email)) next.email = 'Enter a valid email';
      if (!required(phone)) next.phone = 'Phone number is required';
      else if (!isPhone(phone)) next.phone = 'Enter a valid phone number';
    }
    setErrors(next);
    if (Object.keys(next).length) {
      haptic.error();
      return;
    }
    if (API_ENABLED) {
      void saveRemote();
      return;
    }
    const org: Organization = {
      id: orgId,
      name: name.trim(),
      logo: photo ?? existing?.logo ?? user.avatar,
      cover: cover ?? existing?.cover ?? IMG.orgTulips,
      type: type ?? 'Promoter',
      category: categories[0] ?? existing?.category ?? 'Music',
      description: description.trim(),
      followers: existing?.followers ?? 0,
      rating: existing?.rating ?? 0,
      ratingCount: existing?.ratingCount ?? 0,
      verified: existing?.verified ?? false,
      categories,
      email: email.trim(),
      phone: phone ? `${countryCode} ${phone}` : '',
      socials,
      country,
      state: region.trim() || undefined,
      city,
      location,
      zipcode,
      ownerId: 'me',
    };
    upsertOrganization(org);
    setOrganizationDone(true);
    haptic.success();
    if (editing) {
      toast('Organization updated', 'success');
      router.back();
      return;
    }
    router.push('/organizer/team-roles');
  };

  return (
    <Screen
      scroll
      keyboard
      footer={<Button title="Save & Continue" variant="white" loading={saving} onPress={save} />}>
      <Header left="back" onBack={onBack} />
      <WizardHeading
        title={editing ? 'Edit Organization' : 'Create Organization'}
        subtitle={editing ? 'Update your organization details.' : 'Start organization inside existing account.'}
      />

      {cover ? (
        <View style={styles.coverWrap}>
          <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" />
          <Pressable onPress={() => setCover(null)} style={styles.remove} hitSlop={6} accessibilityLabel="Remove cover">
            <View style={styles.removeDot}>
              <Icon name="close" size={9} color={colors.white} />
            </View>
            <AppText variant="caption">Remove</AppText>
          </Pressable>
        </View>
      ) : (
        <UploadDropzone title="Upload Files" subtitle="Upload profile Cover" cta="Upload" onPick={pickCover} />
      )}

      <AppText variant="label" style={styles.label}>
        Profile Picture
      </AppText>
      <ProfilePhotoPicker value={photo} onChange={setPhoto} />

      <Input label="Organization Name" placeholder="NightBloom" value={name}
        onChangeText={(t) => {
          setName(t);
          clearError('name');
        }}
        error={errors.name} autoCapitalize="words" />
      <Select label="Organization Type" options={typeOptions}
        value={type}
        onChange={(v) => {
          setType(v);
          clearError('type');
        }}
        error={errors.type ?? taxonomyError} sheetTitle="Organization Type" />
      <Input
        label="Description"
        placeholder="Brand Bio And Purpose"
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={200}
      />

      <AppText variant="label" style={styles.label}>
        Categories
      </AppText>
      <View style={styles.chips}>
        {categoryOptions.map((c) => (
          <Chip key={c} label={API_ENABLED ? categoryLabel(c) : c} selected={categories.includes(c)} removable onPress={() => toggleCategory(c)} />
        ))}
        {/* Custom categories are offline-only: the API accepts taxonomy keys only. */}
        {API_ENABLED ? null : <AddCustomChip placeholder="e.g. Drag Performer" onAdd={addCategory} />}
      </View>

      <Input
        label="Email Address"
        placeholder="Enter Your Email"
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          clearError('email');
        }}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
      />
      <PhoneInput
        label="Phone Number"
        value={phone}
        onChangeText={(t) => {
          setPhone(t);
          clearError('phone');
        }}
        countryCode={countryCode}
        onCountryChange={setCountryCode}
        error={errors.phone}
      />

      <SocialLinksEditor value={socials} onChange={setSocials} />

      <View style={styles.row}>
        <CountrySelect
          value={country}
          onChange={(c) => {
            setRegion((r) => stateAfterCountryChange(country, c, r));
            setCountry(c);
          }}
          containerStyle={styles.flex}
        />
        <Input label="City" placeholder="City" value={city} onChangeText={setCity} containerStyle={styles.flex} />
      </View>
      <StateSelect country={country} value={region} onChange={setRegion} />
      <EventLocationPicker
        label="Location"
        value={location}
        onChangeText={setLocation}
        onLocated={(a) => {
          setLocation(a.label);
          if (a.city) setCity(a.city);
          if (a.country) {
            const next = findCountry(a.country)?.name ?? a.country;
            setRegion((r) => (a.state ? a.state : stateAfterCountryChange(country, next, r)));
            setCountry(next);
          } else if (a.state) setRegion(a.state);
          if (a.zipcode) setZipcode(a.zipcode);
        }}
      />
      <Input label="Zipcode" placeholder="Enter" value={zipcode} onChangeText={setZipcode} keyboardType="number-pad" />

      <ConfirmDialog
        visible={confirmGuest}
        onClose={() => setConfirmGuest(false)}
        icon={<Icon name="people" size={56} color={colors.primary} />}
        title="Continue as Guest?"
        message="Organizer tools need an organization. You can create one anytime from Settings → Become Organizer."
        cancelLabel="Stay"
        confirmLabel="Continue as Guest"
        confirmVariant="primary"
        onConfirm={continueAsGuest}
      />
    </Screen>
  );
}

export default CreateOrganizationScreen;

/** "+1 555 123 4567" (local) or "+15551234567" (server) → dial code + national number. */
function splitPhone(phone?: string) {
  if (!phone) return { code: '+1', number: '' };
  const spaced = phone.match(/^(\+\d+)\s+(.*)$/);
  if (spaced) return { code: spaced[1]!, number: spaced[2]! };
  if (/^\+1\d{10}$/.test(phone)) return { code: '+1', number: phone.slice(2) };
  const intl = phone.match(/^(\+\d{2})(\d+)$/);
  return intl ? { code: intl[1]!, number: intl[2]! } : { code: '+1', number: phone.replace(/^\+/, '') };
}

const styles = StyleSheet.create({
  label: { marginBottom: 10 },
  coverWrap: { height: 150, borderRadius: radius.xl, overflow: 'hidden', marginBottom: 16, backgroundColor: colors.surface },
  cover: { ...StyleSheet.absoluteFill },
  remove: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  removeDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 20 },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
});
