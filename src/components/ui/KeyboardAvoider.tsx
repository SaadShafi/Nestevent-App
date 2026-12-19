import { type ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

type Props = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * Space that already sits between this view's bottom edge and the bottom of the screen, or that the content
   * can let the keyboard cover (e.g. an input bar's own safe-area padding). Subtracted from the keyboard height.
   */
  bottomOffset?: number;
};

/**
 * Lifts its content above the keyboard by padding its bottom with the live keyboard height (animated in sync
 * with the keyboard). Unlike KeyboardAvoidingView it never reads this view's layout frame: that frame is relative
 * to the parent, so inside a Screen with top safe-area padding KeyboardAvoidingView under-lifted by the top inset
 * and inputs ended up behind the keyboard. Use it for views that reach the bottom of the screen.
 */
export function KeyboardAvoider({ children, style, bottomOffset = 0 }: Props) {
  const { height } = useReanimatedKeyboardAnimation();
  const animated = useAnimatedStyle(() => ({
    // `height` is 0 when closed and -keyboardHeight when open.
    paddingBottom: Math.max(-height.value - bottomOffset, 0),
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
