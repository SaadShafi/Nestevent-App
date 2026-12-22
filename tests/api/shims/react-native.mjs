export const Platform = { OS: 'ios', select: (o) => o.ios ?? o.default };
export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
export const Linking = { openURL: async () => true, openSettings: async () => true, canOpenURL: async () => false, addEventListener: () => ({ remove() {} }) };
export const Share = { share: async () => ({ action: 'dismissedAction' }) };
