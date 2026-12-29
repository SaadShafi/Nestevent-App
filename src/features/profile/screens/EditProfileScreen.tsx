import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, applyProfile, errorMessage, isApiError, usersApi, CLIENT_VALIDATION, serverFieldErrors } from '@/api';
import { isRemoteUri, uploadAvatarFromUri, uploadCoverMedia } from '@/api/ext/social';
import { LocationPicker } from '@/components/LocationPicker';
import { pickImages, ProfilePhotoPicker } from '@/components/PhotoPicker';
import { SocialLinksEditor, type Socials } from '@/components/SocialLinksEditor';
import { AppText, Button, COUNTRY_CODES, CountrySelect, Header, Icon, Input, PhoneInput, Screen, StateSelect, stateAfterCountryChange, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isEmail, isPhone, isZip, required } from '@/lib/validation';
import { useAuthStore } from '@/store';
import { colors, radius } from '@/theme';

function splitPhone(phone: string): { code: string; number: string } {
  const match = COUNTRY_CODES.map((c) => c.code)
    .sort((a, b) => b.length - a.length)
    .find((code) => phone.startsWith(code));
  if (!match) return { code: '+1', number: phone };
  return { code: match, number: phone.slice(match.length).trim() };
}

/** Edit Profile form, prefilled from the auth store. */
export function EditProfileScreen() {
  const router = useRouter();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);

  const initialPhone = splitPhone(user.phone);
  const [avatar, setAvatar] = useState<string | null>(user.avatar || null);
  // R3: profile cover (API: uploaded with purpose `cover` on save, then PATCH /users/me { cover }).
  const [cover, setCover] = useState<string | null>(user.cover || null);
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [email, setEmail] = useState(user.email);
  const [countryCode, setCountryCode] = useState(initialPhone.code);
  const [phone, setPhone] = useState(initialPhone.number);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [socials, setSocials] = useState<Socials>(user.socials);
  const [country, setCountry] = useState(user.country ?? '');
  const [region, setRegion] = useState(user.state ?? '');
  const [city, setCity] = useState(user.city ?? '');
  const [location, setLocation] = useState(user.location);
  const [zipcode, setZipcode] = useState(user.zipcode ?? '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<
    Partial<Record<'firstName' | 'lastName' | 'email' | 'phone' | 'displayName' | 'zipcode', string>>
  >({});
  const clear = (k: keyof typeof errors) => {
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  /** API: avatar via presign → /media/avatar/confirm, profile fields via PATCH /users/me. */
  const saveRemote = async () => {
    const first = firstName.trim();
    const last = lastName.trim();
    const name = displayName.trim() || `${first} ${last}`.trim();
    setBusy(true);
    try {
      if (avatar && !isRemoteUri(avatar) && avatar !== user.avatar) await uploadAvatarFromUri(avatar);
      const coverChanged = (cover ?? '') !== (user.cover ?? '');
      const coverUrl = coverChanged && cover ? await uploadCoverMedia(cover) : undefined;
      const me = await usersApi.updateMe({
        firstName: first,
        lastName: last,
        ...(name !== user.displayName ? { displayName: name } : {}),
        bio: bio.trim(),
        socials,
        location: { address: location.trim(), city: city.trim() || undefined, state: region.trim() || undefined, country: country.trim() || undefined, zipcode: zipcode.trim() || undefined },
        ...(!avatar && user.avatar ? { avatar: '' as const } : {}),
        // `null` clears the cover server-side (the DTO's @IsOptional lets it through; the service $sets it).
        ...(coverChanged ? { cover: coverUrl ?? (null as unknown as string) } : {}),
      });
      applyProfile(me);
      haptic.success();
      // Email / phone need a verification code (POST /users/me/email|phone → /confirm) — not part of this form yet.
      const contactChanged = email.trim().toLowerCase() !== user.email.trim().toLowerCase() || `${countryCode} ${phone.trim()}` !== user.phone;
      toast(contactChanged ? 'Profile updated. Email and phone changes need verification and were not saved.' : 'Profile updated', contactChanged ? 'info' : 'success');
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      haptic.error();
      if (isApiError(e) && e.code === 'DISPLAY_NAME_TAKEN') {
        const suggestions = (e.details as { suggestions?: string[] } | undefined)?.suggestions ?? [];
        setErrors((x) => ({ ...x, displayName: suggestions.length ? `Taken. Try ${suggestions.slice(0, 3).join(', ')}` : 'This display name is taken' }));
      } else {
        const { fields, other } = serverFieldErrors(
          e,
          { 'location.address': 'location', 'location.city': 'city', 'location.country': 'country', 'location.zipcode': 'zipcode' },
          'Could not update your profile',
          ['firstName', 'lastName', 'email', 'phone', 'displayName', 'zipcode'] as const,
        );
        setErrors((x) => ({ ...x, ...fields }));
        if (other) toast(other, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const pickCover = async () => {
    haptic.light();
    const [uri] = await pickImages();
    if (uri) setCover(uri);
  };

  const save = () => {
    if (busy) return;
    const next: typeof errors = {};
    // API mode: PATCH /users/me validates; its messages are shown under the fields.
    if (CLIENT_VALIDATION) {
      if (!required(firstName)) next.firstName = 'First name is required';
      if (!required(lastName)) next.lastName = 'Last name is required';
      if (!required(email)) next.email = 'Email is required';
      else if (!isEmail(email)) next.email = 'Enter a valid email address';
      if (!required(phone)) next.phone = 'Phone number is required';
      else if (!isPhone(phone)) next.phone = 'Enter a valid phone number';
      if (!required(displayName)) next.displayName = 'Display name is required';
      if (zipcode.trim() && !isZip(zipcode)) next.zipcode = 'Enter a valid zipcode';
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
    const first = firstName.trim();
    const last = lastName.trim();
    updateUser({
      avatar: avatar ?? user.avatar,
      cover: cover ?? undefined,
      firstName: first,
      lastName: last,
      displayName: displayName.trim() || `${first} ${last}`.trim(),
      email: email.trim(),
      phone: `${countryCode} ${phone.trim()}`,
      bio: bio.trim(),
      socials,
      country: country.trim() || undefined,
      state: region.trim() || undefined,
      city: city.trim() || undefined,
      location: location.trim(),
      zipcode: zipcode.trim() || undefined,
    });
    haptic.success();
    toast('Profile updated', 'success');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <Screen scroll keyboard edges={['top']} footer={<Button variant="white" title="Save & Continue" loading={busy} onPress={save} />}>
      <Header title="Edit Profile" />

      <Pressable
        onPress={pickCover}
        style={styles.cover}
        accessibilityRole="button"
        accessibilityLabel={cover ? 'Change cover photo' : 'Add cover photo'}>
        {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : null}
        <View style={styles.coverLabel}>
          <Icon name="image-outline" size={16} color={colors.white} />
          <AppText variant="captionMedium">{cover ? 'Change Cover' : 'Add Cover Photo'}</AppText>
        </View>
        {cover ? (
          <Pressable onPress={() => setCover(null)} style={styles.coverRemove} hitSlop={8} accessibilityLabel="Remove cover photo">
            <Icon name="close" size={14} color={colors.white} />
          </Pressable>
        ) : null}
      </Pressable>

      <ProfilePhotoPicker value={avatar} onChange={setAvatar} />

      <View style={styles.row}>
        <Input
          label="First Name"
          placeholder="Enter"
          value={firstName}
          onChangeText={(t) => {
            setFirstName(t);
            clear('firstName');
          }}
          error={errors.firstName}
          autoCapitalize="words"
          containerStyle={styles.half}
        />
        <Input
          label="Last Name"
          placeholder="Enter"
          value={lastName}
          onChangeText={(t) => {
            setLastName(t);
            clear('lastName');
          }}
          error={errors.lastName}
          autoCapitalize="words"
          containerStyle={styles.half}
        />
      </View>

      <Input
        label="Email Address"
        placeholder="Enter Your Email"
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          clear('email');
        }}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="emailAddress"
      />

      <PhoneInput
        label="Phone Number"
        value={phone}
        onChangeText={(t) => {
          setPhone(t);
          clear('phone');
        }}
        error={errors.phone}
        countryCode={countryCode}
        onCountryChange={setCountryCode}
      />

      <Input
        label="Display Name"
        placeholder="Enter"
        value={displayName}
        onChangeText={(t) => {
          setDisplayName(t);
          clear('displayName');
        }}
        error={errors.displayName}
        autoCapitalize="words"
      />

      <Input label="Bio" placeholder="Write A Bio" value={bio} onChangeText={setBio} multiline maxLength={200} showCounter />

      <SocialLinksEditor value={socials} onChange={setSocials} />

      <View style={styles.row}>
        <CountrySelect
          value={country}
          onChange={(c) => {
            setRegion((r) => stateAfterCountryChange(country, c, r));
            setCountry(c);
          }}
          containerStyle={styles.half}
        />
        <Input label="City" placeholder="City" value={city} onChangeText={setCity} autoCapitalize="words" containerStyle={styles.half} />
      </View>

      <StateSelect country={country} value={region} onChange={setRegion} />

      <LocationPicker label="Location" value={location} onChangeText={setLocation} />

      <Input
        label="Zipcode"
        placeholder="Enter"
        value={zipcode}
        onChangeText={(t) => {
          setZipcode(t);
          clear('zipcode');
        }}
        error={errors.zipcode}
        keyboardType="number-pad"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  cover: {
    height: 120,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  coverLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  coverRemove: { position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});

export default EditProfileScreen;
