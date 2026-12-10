import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Alert } from '../../Components/AppAlert';
import api from '../../api';
import AdminSkeleton from '../Components/AdminSkeleton';

const CODE_TYPES = [
  { key: 'product', label: 'Product' },
  { key: 'tackOrder', label: 'Take Order' },
  { key: 'billing', label: 'Billing' },
  { key: 'loan', label: 'Loan' },
  { key: 'customer', label: 'Customer' },
  { key: 'category', label: 'Category' },
  { key: 'metal', label: 'Metal' },
] as const;

type CodeType = (typeof CODE_TYPES)[number]['key'];
type CodeConfig = { prefix: string; digits: number | string };
type CodeSettingsData = {
  shopPrefix: string;
  separator: string;
  codes: Record<CodeType, CodeConfig>;
};
type CodeSettingsPayload = {
  shopPrefix: string;
  separator: string;
  codes: Record<CodeType, { prefix: string; digits: number }>;
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (typeof error !== 'object' || error === null) return fallback;
  if ('message' in error && typeof error.message === 'string') return error.message;
  return fallback;
};

function getSettingsPayload(settings: CodeSettingsData): CodeSettingsPayload {
  const codes = {} as CodeSettingsPayload['codes'];
  for (const { key } of CODE_TYPES) {
    codes[key] = {
      ...settings.codes[key],
      digits: Number(settings.codes[key].digits),
    };
  }
  return { ...settings, codes };
}

function CodeSettings({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState<CodeSettingsData | null>(null);
  const [savedSettings, setSavedSettings] = useState<CodeSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadSettings = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setLoadError('');

    try {
      const { data } = await api.get('/code-settings');
      setSettings(data as CodeSettingsData);
      setSavedSettings(data as CodeSettingsData);
    } catch (error) {
      console.error('Failed to load code settings:', error);
      setLoadError(getErrorMessage(error, 'Could not load code settings.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const hasChanges = useMemo(() => (
    settings && savedSettings
      ? JSON.stringify(getSettingsPayload(settings)) !== JSON.stringify(getSettingsPayload(savedSettings))
      : false
  ), [savedSettings, settings]);

  const updateShopPrefix = (value: string) => {
    setSettings(current => current ? { ...current, shopPrefix: value.toUpperCase() } : current);
  };

  const updateSeparator = (separator: string) => {
    setSettings(current => current ? { ...current, separator } : current);
  };

  const updateCode = (key: CodeType, field: keyof CodeConfig, value: string) => {
    setSettings(current => current ? {
      ...current,
      codes: {
        ...current.codes,
        [key]: {
          ...current.codes[key],
          [field]: field === 'prefix' ? value.toUpperCase() : value,
        },
      },
    } : current);
  };

  const saveSettings = async () => {
    if (!settings || saving || !hasChanges) return;
    const payload = getSettingsPayload(settings);
    if (!/^[A-Za-z0-9]{1,10}$/.test(payload.shopPrefix.trim())) {
      Alert.alert('Invalid shop prefix', 'Use 1 to 10 letters or numbers for the shop prefix.');
      return;
    }
    if (!['-', '_', '/'].includes(payload.separator)) {
      Alert.alert('Invalid separator', 'Choose a supported code separator.');
      return;
    }
    for (const { key, label } of CODE_TYPES) {
      const config = payload.codes[key];
      if (!/^[A-Za-z0-9]{1,12}$/.test(config.prefix.trim())) {
        Alert.alert('Invalid type code', `${label} prefix must contain 1 to 12 letters or numbers.`);
        return;
      }
      if (!Number.isInteger(config.digits) || config.digits < 1 || config.digits > 8) {
        Alert.alert('Invalid number length', `${label} number length must be between 1 and 8.`);
        return;
      }
    }

    setSaving(true);
    try {
      const { data } = await api.put('/code-settings', payload);
      setSettings(data as CodeSettingsData);
      setSavedSettings(data as CodeSettingsData);
      Alert.alert('Success', 'Code settings updated successfully.');
    } catch (error) {
      console.error('Failed to save code settings:', error);
      Alert.alert('Save failed', getErrorMessage(error, 'Could not save code settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-primary">
      <StatusBar barStyle="light-content" />
      <View className="h-16 flex-row items-center border-b border-[#00382E] bg-primary px-4">
        <Pressable
          onPress={onBack}
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
          accessibilityRole="button"
          accessibilityLabel="Back to more options"
        >
          <Text className="text-2xl font-bold text-white">‹</Text>
        </Pressable>
        <View className="flex-1">
          <Text className="text-base font-extrabold tracking-wide text-white">Code Generation</Text>
          <Text className="text-[10px] font-medium text-emerald-200">Sri Golds · Admin Preferences</Text>
        </View>
      </View>

      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-8 pt-4"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadSettings(true)}
            tintColor="#004D40"
          />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="gap-2 rounded-2xl bg-[#003B3B] p-5">
          <Text className="text-xs font-bold uppercase tracking-widest text-emerald-200">
            Admin preferences
          </Text>
          <Text className="text-xl font-black text-white">Code Generation</Text>
          <Text className="text-xs leading-5 text-white/75">
            Set the shop prefix, type codes, separators, and sequence length used for new records.
            Billing invoices use the shop name, date, and a continuous sequence.
          </Text>
        </View>

        {loading && !refreshing ? (
          <View className="gap-4 rounded-2xl border border-slate-200 bg-white p-4">
            {[0, 1, 2, 3, 4, 5].map(index => (
              <View key={index} className="gap-2">
                <AdminSkeleton className="h-3 w-1/3 rounded" />
                <AdminSkeleton className="h-11 w-full rounded-xl" />
              </View>
            ))}
          </View>
        ) : loadError && !settings ? (
          <View className="items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-semibold text-rose-800">{loadError}</Text>
            <Pressable
              onPress={() => loadSettings()}
              className="rounded-xl bg-primary px-4 py-2.5"
              accessibilityRole="button"
              accessibilityLabel="Retry loading code settings"
            >
              <Text className="text-xs font-bold text-white">Try Again</Text>
            </Pressable>
          </View>
        ) : settings ? (
          <>
            {loadError ? (
              <Text className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {loadError}
              </Text>
            ) : null}
            <View className="gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <Text className="text-base font-extrabold text-slate-900">Code format</Text>
              <View className="gap-2">
                <Text className="text-xs font-bold text-slate-700">Shop prefix</Text>
                <TextInput
                  value={settings.shopPrefix}
                  onChangeText={updateShopPrefix}
                  maxLength={10}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm font-semibold uppercase text-slate-800"
                  accessibilityLabel="Shop prefix"
                />
                <Text className="text-[10px] text-slate-500">
                  Defaults to the first two characters of the shop name.
                </Text>
              </View>
              <View className="gap-2">
                <Text className="text-xs font-bold text-slate-700">Separator</Text>
                <View className="flex-row gap-2">
                  {[
                    { value: '-', label: 'Hyphen (-)' },
                    { value: '_', label: 'Underscore (_)' },
                    { value: '/', label: 'Slash (/)' },
                  ].map(option => (
                    <Pressable
                      key={option.value}
                      onPress={() => updateSeparator(option.value)}
                      className={`flex-1 items-center rounded-xl border px-2 py-3 ${
                        settings.separator === option.value
                          ? 'border-primary bg-emerald-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: settings.separator === option.value }}
                    >
                      <Text className={`text-xs font-bold ${
                        settings.separator === option.value ? 'text-primary-dark' : 'text-slate-600'
                      }`}>
                        {option.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>

            <View className="gap-3">
              <Text className="px-1 text-base font-extrabold text-slate-900">Record code formats</Text>
              {CODE_TYPES.map(({ key, label }) => {
                if (key === 'billing') {
                  return (
                    <View
                      key={key}
                      className="gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                    >
                      <Text className="text-sm font-extrabold text-slate-900">{label}</Text>
                      <Text className="text-xs leading-5 text-slate-500">
                        Fixed format: shop name, date, and continuous sequence.
                      </Text>
                      <View className="rounded-xl bg-emerald-50 px-3 py-3">
                        <Text className="font-mono text-sm font-bold text-emerald-900">
                          Shop-YYYYMMDD-001
                        </Text>
                      </View>
                    </View>
                  );
                }

                const config = settings.codes[key];
                const requestedDigits = Number(config.digits) || 3;
                const digits = requestedDigits >= 1 && requestedDigits <= 8 ? requestedDigits : 3;
                const preview = [
                  settings.shopPrefix || 'SR',
                  config.prefix || 'PR',
                  '1'.padStart(digits, '0'),
                ].join(settings.separator);

                return (
                  <View
                    key={key}
                    className="gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <Text className="text-sm font-extrabold text-slate-900">{label}</Text>
                    <View className="flex-row gap-3">
                      <View className="flex-1 gap-2">
                        <Text className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Type code
                        </Text>
                        <TextInput
                          value={config.prefix}
                          onChangeText={value => updateCode(key, 'prefix', value)}
                          maxLength={12}
                          autoCapitalize="characters"
                          autoCorrect={false}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-semibold uppercase text-slate-800"
                          accessibilityLabel={`${label} type code`}
                        />
                      </View>
                      <View className="w-28 gap-2">
                        <Text className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Number length
                        </Text>
                        <TextInput
                          value={String(config.digits)}
                          onChangeText={value => updateCode(key, 'digits', value)}
                          keyboardType="number-pad"
                          maxLength={1}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800"
                          accessibilityLabel={`${label} number length`}
                        />
                      </View>
                    </View>
                    <View className="flex-row items-center rounded-xl bg-emerald-50 px-3 py-3">
                      <Text className="mr-2 text-xs font-bold text-emerald-800">Example</Text>
                      <Text className="flex-1 font-mono text-sm font-bold text-emerald-900" numberOfLines={1}>
                        {preview}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>

            <Pressable
              onPress={saveSettings}
              disabled={saving || !hasChanges}
              className={`min-h-12 flex-row items-center justify-center rounded-xl bg-primary px-5 py-3 ${
                saving || !hasChanges ? 'opacity-50' : 'active:opacity-90'
              }`}
              accessibilityRole="button"
              accessibilityLabel="Save code settings"
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-bold text-white">Save Code Settings</Text>
              )}
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default CodeSettings;
