import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Alert } from '../../Components/AppAlert';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import api from '../../api';
import AdminSkeleton from '../Components/AdminSkeleton';
import type { CurrentRateSet } from './AllGoldRate';

type RateSpec = {
  key: string;
  metal_type: string;
  purity: string;
  rate_unit: 'gram' | 'carat';
  price?: string;
};

type RateForm = {
  id: string | number | null;
  expected_version: number | null;
  status: string;
  updated_at: string | null;
  updated_by_name: string;
  rate_date: string;
  effective_from: string;
  making_charge_type: 'Percentage' | 'Fixed Amount';
  making_charge_value: string;
  wastage_percentage: string;
  reason: string;
  rate_specs: RateSpec[];
  rates: Record<string, string>;
};

type MetalCatalogItem = {
  name?: string;
  status?: string;
  purity?: string;
  purity_options?: string | { purity?: unknown; price?: unknown }[];
};

type Props = {
  onCancel: () => void;
  onSaved: () => void;
  onAddMetalType?: () => void;
  initialRateSet?: CurrentRateSet;
};

const rateKey = (metal: string, purity: string) =>
  `${metal.trim().toLowerCase()}\u0000${purity.trim().toLowerCase()}`;

const localDate = (date: Date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const localDateTime = (date: Date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

function rateSpecsFromMetals(metals: MetalCatalogItem[]): RateSpec[] {
  const specs: RateSpec[] = [];
  const seen = new Set<string>();

  for (const metal of metals) {
    if (metal.status !== 'Active') continue;
    const name = String(metal.name || '').trim();
    let purityOptions = metal.purity_options;
    if (typeof purityOptions === 'string') {
      try {
        purityOptions = JSON.parse(purityOptions) as MetalCatalogItem['purity_options'];
      } catch (error) {
        console.error(`Could not read purity options for ${name}:`, error);
        purityOptions = undefined;
      }
    }

    if (!Array.isArray(purityOptions) || !purityOptions.length) {
      purityOptions = String(metal.purity || '')
        .split(',')
        .map(purity => ({ purity: purity.trim(), price: '' }));
    }

    for (const option of purityOptions) {
      const purity = String(option?.purity || '').trim();
      const key = rateKey(name, purity);
      if (!name || !purity || seen.has(key)) continue;
      seen.add(key);
      const price = option?.price == null || Number(option.price) <= 0
        ? ''
        : String(option.price);
      specs.push({
        key,
        metal_type: name,
        purity,
        price,
        rate_unit: name.toLowerCase() === 'diamond' ? 'carat' : 'gram',
      });
    }
  }
  return specs;
}

function blankForm(rateSpecs: RateSpec[] = []): RateForm {
  const now = new Date();
  return {
    id: null,
    expected_version: null,
    status: 'Draft',
    updated_at: null,
    updated_by_name: '',
    rate_date: localDate(now),
    effective_from: localDateTime(now),
    making_charge_type: 'Percentage',
    making_charge_value: '0',
    wastage_percentage: '0',
    reason: '',
    rate_specs: rateSpecs,
    rates: Object.fromEntries(rateSpecs.map(({ key, price }) => [key, price || ''])),
  };
}

function formFromBatch(
  batch: CurrentRateSet,
  catalogSpecs: RateSpec[],
  activeCopy = false,
): RateForm {
  const specs = [...catalogSpecs];
  const knownSpecs = new Set(specs.map(spec => spec.key));
  for (const rate of batch.rates) {
    const key = rateKey(rate.metal_type, rate.purity);
    if (knownSpecs.has(key)) continue;
    knownSpecs.add(key);
    specs.push({
      key,
      metal_type: rate.metal_type,
      purity: rate.purity,
      rate_unit: rate.rate_unit === 'carat' ? 'carat' : 'gram',
    });
  }

  const date = batch.effective_from ? new Date(batch.effective_from) : null;
  return {
    ...blankForm(specs),
    id: !activeCopy && batch.status === 'Draft' ? batch.id ?? null : null,
    expected_version:
      !activeCopy && batch.status === 'Draft' ? batch.version ?? null : null,
    status: !activeCopy && batch.status === 'Draft' ? 'Draft' : 'Draft',
    updated_at: batch.updated_at ?? null,
    updated_by_name: batch.updated_by_name ?? '',
    rate_date: batch.rate_date?.slice(0, 10) || localDate(new Date()),
    effective_from:
      date && !Number.isNaN(date.getTime())
        ? localDateTime(date)
        : localDateTime(new Date()),
    making_charge_type:
      batch.making_charge_type === 'Fixed Amount' ? 'Fixed Amount' : 'Percentage',
    making_charge_value: String(batch.making_charge_value ?? '0'),
    wastage_percentage: String(batch.wastage_percentage ?? '0'),
    rates: Object.fromEntries(
      specs.map(({ key, metal_type, purity, price }) => {
        const existing = batch.rates.find(
          rate => rateKey(rate.metal_type, rate.purity) === rateKey(metal_type, purity),
        );
        return [key, existing
          ? String(existing.rate_per_unit ?? existing.rate_per_gram ?? '')
          : price || ''];
      }),
    ),
  };
}

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (typeof error !== 'object' || error === null) return fallback;
  if ('message' in error && typeof error.message === 'string') return error.message;
  return fallback;
};

const formatRateLabel = (metal: string, purity: string) => {
  const labels: Record<string, string> = {
    '999': '24K (999)',
    '916': '22K (916)',
    '833': '20K (833)',
    '750': '18K (750)',
    '585': '14K (585)',
  };
  const normalized = purity.trim().toUpperCase();
  const karatCode = normalized.endsWith('K') ? {
    '24K': '999',
    '22K': '916',
    '20K': '833',
    '18K': '750',
    '14K': '585',
  }[normalized] : normalized;
  const code = karatCode || normalized;
  const label = metal.trim().toLowerCase() === 'gold' ? labels[code] : undefined;
  return `${metal} · ${label || purity}`;
};

function AddGoldrate({ onCancel, onSaved, onAddMetalType, initialRateSet }: Props) {
  const [form, setForm] = useState<RateForm>(() => blankForm());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [saving, setSaving] = useState(false);
  const [reasonOption, setReasonOption] = useState('');

  useEffect(() => {
    let active = true;
    const loadFormData = async () => {
      setLoading(true);
      setLoadError('');
      setHistoryError('');
      const [metalsResult, historyResult] = await Promise.allSettled([
        api.get('/metals'),
        api.get('/gold-rates/history'),
      ]);

      if (!active) return;
      if (metalsResult.status === 'rejected') {
        console.error('Failed to load metals for daily rates:', metalsResult.reason);
        setLoadError(getErrorMessage(
          metalsResult.reason,
          'Could not load active metals and purities.',
        ));
        setLoading(false);
        return;
      }

      if (!Array.isArray(metalsResult.value.data)) {
        setLoadError('The metals API returned an invalid catalog.');
        setLoading(false);
        return;
      }

      const specs = rateSpecsFromMetals(metalsResult.value.data as MetalCatalogItem[]);
      if (initialRateSet) {
        setForm(formFromBatch(initialRateSet, specs, initialRateSet.status !== 'Draft'));
      } else if (historyResult.status === 'fulfilled') {
        const batches = Array.isArray(historyResult.value.data?.batches)
          ? historyResult.value.data.batches as CurrentRateSet[]
          : [];
        const draft = batches.find(batch => batch.status === 'Draft');
        setForm(draft ? formFromBatch(draft, specs) : blankForm(specs));
      } else {
        console.error('Failed to load rate drafts:', historyResult.reason);
        setHistoryError(getErrorMessage(
          historyResult.reason,
          'Rate history could not be loaded. A new rate set can still be created.',
        ));
        setForm(blankForm(specs));
      }
      setLoading(false);
    };

    loadFormData();
    return () => {
      active = false;
    };
  }, [initialRateSet]);

  const setField = <K extends keyof Omit<RateForm, 'rates' | 'rate_specs'>>(
    field: K,
    value: RateForm[K],
  ) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const setRate = (key: string, value: string) => {
    setForm(current => ({
      ...current,
      rates: { ...current.rates, [key]: value },
    }));
  };

  const persistAndActivate = async () => {
    const enteredRates = form.rate_specs
      .filter(({ key }) => form.rates[key]?.trim())
      .map(({ key, metal_type, purity, rate_unit }) => ({
        metal_type,
        purity,
        rate_unit,
        rate_per_unit: Number(form.rates[key]),
      }));
    const invalidRate = enteredRates.find(
      rate => !Number.isFinite(rate.rate_per_unit) || rate.rate_per_unit <= 0,
    );
    if (invalidRate) {
      Alert.alert(
        'Invalid rate',
        `Enter a positive rate for ${invalidRate.metal_type} ${invalidRate.purity}.`,
      );
      return;
    }
    if (!enteredRates.length) {
      Alert.alert('Rate required', 'Enter at least one metal purity rate.');
      return;
    }
    if (!form.reason.trim()) {
      Alert.alert('Reason required', 'Select or enter a reason for this rate change.');
      return;
    }

    const payload = {
      rate_date: form.rate_date,
      effective_from: form.effective_from,
      making_charge_type: form.making_charge_type,
      making_charge_value: Number(form.making_charge_value || 0),
      wastage_percentage: Number(form.wastage_percentage || 0),
      reason: form.reason.trim(),
      rates: enteredRates,
    };

    setSaving(true);
    try {
      if (form.id !== null) {
        if (!form.expected_version) {
          throw new Error('The saved draft is missing its version. Reload the draft and try again.');
        }
        const { data: batch } = await api.put<CurrentRateSet>(
          `/gold-rates/${form.id}`,
          { ...payload, expected_version: form.expected_version },
        );
        await api.post(`/gold-rates/${batch.id}/activate`, { reason: form.reason.trim() });
      } else {
        await api.post('/gold-rates/save-and-activate', payload);
      }
      Alert.alert(
        'Rates activated',
        'The rate set is active for new calculations. Existing invoices keep their saved prices.',
        [{ text: 'OK', onPress: onSaved }],
      );
    } catch (error) {
      console.error('Failed to save and activate daily rates:', error);
      Alert.alert('Could not save rates', getErrorMessage(error, 'Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const validateAndConfirm = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.rate_date) ||
      Number.isNaN(new Date(`${form.rate_date}T00:00:00`).getTime())) {
      Alert.alert('Invalid rate date', 'Enter a valid rate date in YYYY-MM-DD format.');
      return;
    }
    if (Number.isNaN(new Date(form.effective_from).getTime())) {
      Alert.alert('Invalid effective time', 'Enter a valid effective date and time.');
      return;
    }
    const makingCharge = Number(form.making_charge_value || 0);
    if (!Number.isFinite(makingCharge) || makingCharge < 0 || makingCharge > 10000000) {
      Alert.alert('Invalid making charge', 'Enter a value between 0 and 10000000.');
      return;
    }
    const wastage = Number(form.wastage_percentage || 0);
    if (!Number.isFinite(wastage) || wastage < 0 || wastage > 100) {
      Alert.alert('Invalid wastage', 'Enter a percentage between 0 and 100.');
      return;
    }
    Alert.alert(
      'Activate rate set?',
      'Applicable product prices will be recalculated. Previously issued invoices will retain their saved prices.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Activate', onPress: () => { persistAndActivate(); } },
      ],
    );
  };

  const inputClass =
    'mt-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900';
  const groupedSpecs = form.rate_specs.reduce<Record<string, RateSpec[]>>((groups, spec) => {
    (groups[spec.metal_type] ||= []).push(spec);
    return groups;
  }, {});

  return (
    <View className="flex-1 bg-primary">
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View className="mb-2 h-14 flex-row items-center border-b border-[#00382E] bg-primary px-4">
          <Pressable
            className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
            onPress={onCancel}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Back to daily gold rates"
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path d="m15 18-6-6 6-6" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Pressable>
          <View className="flex-1">
            <Text className="text-base font-extrabold tracking-wide text-white">
              {form.id ? 'Update Draft Rates' : initialRateSet ? 'Edit Daily Rates' : 'Create Rate Set'}
            </Text>
            <Text className="text-[10px] font-medium text-emerald-200">
              Sri Golds · Rates and audit
            </Text>
          </View>
        </View>

        <SafeAreaView className="flex-1 bg-background" edges={['bottom', 'left', 'right']}>
          {loading ? (
            <ScrollView contentContainerClassName="gap-4 px-4 py-5">
              {[0, 1, 2, 3].map(section => (
                <View key={section} className="gap-4 rounded-2xl border border-slate-200 bg-surface p-4">
                  <AdminSkeleton className="h-5 w-1/2 rounded" />
                  {[0, 1, 2].map(field => (
                    <View key={field} className="gap-2">
                      <AdminSkeleton className="h-3 w-1/3 rounded" />
                      <AdminSkeleton className="h-11 w-full rounded-xl" />
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          ) : loadError ? (
            <View className="flex-1 items-center justify-center px-6">
              <Text className="text-center text-sm font-semibold text-rose-700">{loadError}</Text>
              <Pressable
                onPress={onCancel}
                className="mt-4 rounded-xl bg-primary px-5 py-3"
                accessibilityRole="button"
              >
                <Text className="font-bold text-white">Back</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <ScrollView
                className="flex-1"
                contentContainerClassName="gap-5 px-4 pb-8 pt-5"
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {historyError ? (
                  <Text className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    {historyError}
                  </Text>
                ) : null}
                {form.id ? (
                  <View className="flex-row items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                    <Text className="text-xs font-bold text-amber-900">Editing saved draft #{form.id}</Text>
                    <Text className="text-xs font-semibold text-amber-800">{form.status}</Text>
                  </View>
                ) : null}

                <View className="gap-4 rounded-2xl border border-slate-200 bg-surface p-4">
                  <View>
                    <Text className="text-base font-extrabold text-slate-900">Schedule & charges</Text>
                    <Text className="mt-1 text-xs text-slate-500">
                      Choose when this rate takes effect and set default jewellery charges.
                    </Text>
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-slate-700">Rate date (YYYY-MM-DD)</Text>
                    <TextInput
                      className={inputClass}
                      value={form.rate_date}
                      onChangeText={value => setField('rate_date', value)}
                      placeholder="YYYY-MM-DD"
                      autoCapitalize="none"
                      accessibilityLabel="Rate date"
                    />
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-slate-700">
                      Effective from (YYYY-MM-DDTHH:mm)
                    </Text>
                    <TextInput
                      className={inputClass}
                      value={form.effective_from}
                      onChangeText={value => setField('effective_from', value)}
                      placeholder="YYYY-MM-DDTHH:mm"
                      autoCapitalize="none"
                      accessibilityLabel="Effective from date and time"
                    />
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-slate-700">Making charge type</Text>
                    <View className="mt-2 flex-row gap-2">
                      {(['Percentage', 'Fixed Amount'] as const).map(type => (
                        <Pressable
                          key={type}
                          className={`flex-1 items-center rounded-xl border px-3 py-3 ${
                            form.making_charge_type === type
                              ? 'border-primary bg-emerald-50'
                              : 'border-slate-200 bg-white'
                          }`}
                          onPress={() => setField('making_charge_type', type)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: form.making_charge_type === type }}
                        >
                          <Text className="text-xs font-bold text-slate-800">{type}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-slate-700">
                      Making charge {form.making_charge_type === 'Percentage' ? '(%)' : '(₹)'}
                    </Text>
                    <TextInput
                      className={inputClass}
                      value={form.making_charge_value}
                      onChangeText={value => setField('making_charge_value', value)}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                    />
                  </View>
                  <View>
                    <Text className="text-xs font-bold text-slate-700">Wastage percentage (%)</Text>
                    <TextInput
                      className={inputClass}
                      value={form.wastage_percentage}
                      onChangeText={value => setField('wastage_percentage', value)}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                    />
                  </View>
                </View>

                <View className="gap-4 rounded-2xl border border-slate-200 bg-surface p-4">
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="flex-1">
                      <Text className="text-base font-extrabold text-slate-900">Metal & purity rates</Text>
                      <Text className="mt-1 text-xs text-slate-500">
                        Enter one or more rates; leave unused purities blank.
                      </Text>
                    </View>
                    {onAddMetalType ? (
                      <Pressable
                        onPress={onAddMetalType}
                        className="rounded-lg bg-primary px-3 py-2"
                        accessibilityRole="button"
                        accessibilityLabel="Add metal type"
                      >
                        <Text className="text-[10px] font-bold text-white">Add Metal</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {!form.rate_specs.length ? (
                    <Text className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
                      No active metals with configured purities are available. Add a metal and purity first.
                    </Text>
                  ) : Object.entries(groupedSpecs).map(([metal, specs]) => (
                    <View key={metal} className="gap-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
                      <Text className="text-sm font-bold text-slate-800">{metal}</Text>
                      {specs.map(spec => (
                        <View
                          key={spec.key}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                        >
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="flex-1 text-xs font-bold text-slate-700">
                              {formatRateLabel(metal, spec.purity)}
                            </Text>
                            <Text className="rounded-md bg-white px-2 py-1 text-[10px] font-semibold text-slate-500">
                              ₹ / {spec.rate_unit === 'carat' ? 'carat' : 'gram'}
                            </Text>
                          </View>
                          <TextInput
                            className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-900"
                            value={form.rates[spec.key] ?? ''}
                            onChangeText={value => setRate(spec.key, value)}
                            keyboardType="decimal-pad"
                            placeholder="Optional"
                            accessibilityLabel={`${metal} ${spec.purity} rate`}
                          />
                        </View>
                      ))}
                    </View>
                  ))}
                </View>

                <View className="gap-4 rounded-2xl border border-slate-200 bg-surface p-4">
                  <View>
                    <Text className="text-base font-extrabold text-slate-900">Audit & activation</Text>
                    <Text className="mt-1 text-xs text-slate-500">
                      Record why the rate set is changing for a clear audit trail.
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {['Daily market price update', 'Market price correction', 'Other'].map(option => (
                      <Pressable
                        key={option}
                        onPress={() => {
                          setReasonOption(option);
                          if (option !== 'Other') setField('reason', option);
                          else setField('reason', '');
                        }}
                        className={`rounded-full border px-3 py-2 ${
                          reasonOption === option
                            ? 'border-primary bg-emerald-50'
                            : 'border-slate-200 bg-white'
                        }`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: reasonOption === option }}
                      >
                        <Text className="text-[10px] font-bold text-slate-700">{option}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {reasonOption === 'Other' ? (
                    <TextInput
                      className={`${inputClass} min-h-24`}
                      value={form.reason}
                      onChangeText={value => setField('reason', value)}
                      placeholder="Enter the reason for this rate change"
                      multiline
                      textAlignVertical="top"
                      maxLength={500}
                      accessibilityLabel="Reason for rate change"
                    />
                  ) : null}
                  <Text className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
                    Review pending work before activation. Previously saved product and loan valuations are not recalculated; saved invoices retain their prices.
                  </Text>
                </View>
              </ScrollView>

              <View className="flex-row gap-3 border-t border-slate-200 bg-surface px-4 py-4">
                <Pressable
                  className="flex-1 items-center rounded-xl border border-slate-300 bg-white px-4 py-3.5"
                  onPress={onCancel}
                  disabled={saving}
                  accessibilityRole="button"
                >
                  <Text className="font-bold text-slate-700">Close</Text>
                </Pressable>
                <Pressable
                  className="flex-1 flex-row items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3.5"
                  onPress={validateAndConfirm}
                  disabled={saving || loading}
                  accessibilityRole="button"
                >
                  {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                  <Text className="font-bold text-white">{saving ? 'Saving…' : 'Save & Activate'}</Text>
                </Pressable>
              </View>
            </>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

export default AddGoldrate;
