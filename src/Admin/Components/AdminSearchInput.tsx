import { Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

type Props = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
};

export default function AdminSearchInput({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
}: Props) {
  return (
    <View className="flex-row items-center rounded-xl border border-border bg-surface px-3">
      <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
        <Path
          d="m21 21-4.35-4.35m2.35-5.65a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z"
          stroke="#64748B"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </Svg>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        className="ml-2 min-h-11 flex-1 text-sm text-slate-800"
        returnKeyType="search"
        accessibilityLabel={accessibilityLabel}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          className="px-1"
          accessibilityRole="button"
          accessibilityLabel={`Clear ${accessibilityLabel.toLowerCase()}`}
        >
          <Text className="text-base text-slate-400">×</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
