import React from "react";
import { View, useWindowDimensions } from "react-native-web";
// Browser preview only; native safe areas require device acceptance.
// ?notch=1 ahmt ein Handy mit Kamera-Aussparung und Gestenleiste nach.
const notch = new URLSearchParams(location.search).get("notch") === "1";
export const SafeAreaProvider = ({ children }) => <>{children}</>;
export function useSafeAreaInsets() {
  const { width, height } = useWindowDimensions();
  if (!notch) return { top: 0, right: 0, bottom: 0, left: 0 };
  return width > height ? { top: 0, right: 0, bottom: 20, left: 40 } : { top: 34, right: 0, bottom: 24, left: 0 };
}
export function SafeAreaView({ style, children, ...rest }) {
  const r = useSafeAreaInsets();
  return <View {...rest} style={[style, { paddingTop: r.top, paddingRight: r.right, paddingBottom: r.bottom, paddingLeft: r.left }]}>{children}</View>;
}
export const initialWindowMetrics = null;
