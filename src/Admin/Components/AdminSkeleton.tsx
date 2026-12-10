import { View, type StyleProp, type ViewStyle } from 'react-native';

export default function AdminSkeleton({
  className,
  style,
}: {
  className: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      className={`bg-slate-200 ${className}`}
      style={style}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
