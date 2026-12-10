import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

export type AdminFilterOption<Value extends string = string> = {
  label: string;
  value: Value;
};

type Props<Value extends string> = {
  title: string;
  value: Value;
  options: readonly AdminFilterOption<Value>[];
  onSelect: (value: Value) => void;
};

export default function AdminFilterSelect<Value extends string>({
  title,
  value,
  options,
  onSelect,
}: Props<Value>) {
  const [visible, setVisible] = useState(false);
  const selectedLabel = options.find(option => option.value === value)?.label ?? title;

  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        className="min-h-12 min-w-0 flex-1 flex-row items-center justify-between rounded-xl border border-border bg-surface px-3"
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${selectedLabel}`}
      >
        <Text className="min-w-0 flex-1 text-xs font-semibold text-slate-800" numberOfLines={1}>
          {selectedLabel}
        </Text>
        <Text className="ml-2 text-sm text-slate-500">⌄</Text>
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View className="flex-1 justify-center bg-slate-950/50 px-5">
          <Pressable
            className="absolute inset-0"
            onPress={() => setVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Close filter options"
          />
          <View className="rounded-2xl bg-surface p-5">
            <Text className="text-lg font-bold text-slate-900">{title}</Text>
            <ScrollView className="mt-4 max-h-80">
              {options.map(option => {
                const selected = value === option.value;
                return (
                  <Pressable
                    key={`${option.value}:${option.label}`}
                    onPress={() => {
                      onSelect(option.value);
                      setVisible(false);
                    }}
                    className={`mb-2 flex-row items-center justify-between rounded-xl border px-4 py-3 ${
                      selected ? 'border-primary bg-primary/10' : 'border-border bg-surface'
                    }`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Select ${option.label}`}
                  >
                    <Text className={`text-sm font-semibold ${selected ? 'text-primary-dark' : 'text-slate-700'}`}>
                      {option.label}
                    </Text>
                    {selected ? <Text className="font-bold text-primary">✓</Text> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
