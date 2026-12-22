// Node test shim: no device location (permission never granted), geocoding returns nothing.
const denied = { status: 'denied', granted: false, canAskAgain: false };
export const Accuracy = { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 };
export const requestForegroundPermissionsAsync = async () => denied;
export const getForegroundPermissionsAsync = async () => denied;
export const getCurrentPositionAsync = async () => { throw new Error('No location in tests'); };
export const getLastKnownPositionAsync = async () => null;
export const reverseGeocodeAsync = async () => [];
export const geocodeAsync = async () => [];
