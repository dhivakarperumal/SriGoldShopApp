import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import api from '../../api';
import AdminSkeleton from '../Components/AdminSkeleton';

export type GoldRate = {
  metal_type: string;
  purity: string;
  rate_per_gram?: number | string;
  rate_per_unit?: number | string;
  rate_unit?: string;
};

export type CurrentRateSet = {
  id?: string | number;
  batch_id?: string;
  status?: 'Draft' | 'Active' | 'Archived' | string;
  version?: number;
  rates: GoldRate[];
  rate_date?: string;
  effective_from?: string;
  updated_at?: string;
  updated_by_name?: string;
  updated_by?: string | number;
  making_charge_type?: string;
  making_charge_value?: number | string;
  wastage_percentage?: number | string;
};

type Props = {
  onBack: () => void;
  onAddRate: () => void;
  onEditRate: (rateSet: CurrentRateSet) => void;
  refreshKey?: number;
};

const HISTORY_PAGE_SIZE = 10;

type RateHistoryEntry = {
  id: string | number;
  metal_type: string;
  purity: string;
  rate_unit?: string;
  previous_rate?: number | string | null;
  new_rate?: number | string | null;
  action: string;
  changed_at: string;
  changed_by?: number | string;
  updated_by_name?: string;
  reason: string;
};
const GOLD_PURITY_LABELS: Record<string, string> = {
  '999': '24K (999)',
  '24K': '24K (999)',
  '916': '22K (916)',
  '22K': '22K (916)',
  '833': '20K (833)',
  '20K': '20K (833)',
  '750': '18K (750)',
  '18K': '18K (750)',
  '585': '14K (585)',
  '14K': '14K (585)',
};
const GOLD_PURITY_CODES: Record<string, string> = {
  '24K': '999',
  '22K': '916',
  '20K': '833',
  '18K': '750',
  '14K': '585',
};
const GOLD_PURITY_ORDER = ['999', '916', '833', '750', '585'];

const normalizeGoldPurity = (purity: string) => {
  const normalized = purity.trim().toUpperCase().replace(/\s+/g, '');
  return GOLD_PURITY_CODES[normalized] ?? normalized;
};

const getRateLabel = (rate: GoldRate) => {
  if (rate.metal_type.toLowerCase() !== 'gold') return rate.purity;
  const purity = rate.purity.trim().toUpperCase().replace(/\s+/g, '');
  return GOLD_PURITY_LABELS[purity] ?? rate.purity;
};

const compareGoldPurity = (first: GoldRate, second: GoldRate) => {
  const firstIndex = GOLD_PURITY_ORDER.indexOf(normalizeGoldPurity(first.purity));
  const secondIndex = GOLD_PURITY_ORDER.indexOf(normalizeGoldPurity(second.purity));
  if (firstIndex === -1 || secondIndex === -1) return 0;
  return firstIndex - secondIndex;
};

const getErrorMessage = (error: unknown, fallback: string): string =>
  typeof error === 'object' &&
  error !== null &&
  'message' in error &&
  typeof error.message === 'string'
    ? error.message
    : fallback;

const formatDate = (value?: string) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
};

const formatDateTime = (value?: string) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-IN');
};

const formatAmount = (value?: number | string) => {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : 'Not set';
};

function AllGoldRate({ onBack, onAddRate, onEditRate, refreshKey = 0 }: Props) {
  const [current, setCurrent] = useState<CurrentRateSet | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [batches, setBatches] = useState<CurrentRateSet[]>([]);
  const [history, setHistory] = useState<RateHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [batchPage, setBatchPage] = useState(1);
  const [changePage, setChangePage] = useState(1);
  const addButtonPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(addButtonPulse, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: true,
        }),
        Animated.timing(addButtonPulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    pulseAnimation.start();
    return () => pulseAnimation.stop();
  }, [addButtonPulse]);

  const fetchCurrentRates = useCallback(async (refresh = false) => {
    setLoadError('');
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const { data } = await api.get<CurrentRateSet>('/gold-rates/current');
      if (!Array.isArray(data?.rates)) {
        throw new Error('The server returned an invalid gold rate set.');
      }
      setCurrent({
        ...data,
        rates: data.rates.filter(
          rate => typeof rate?.metal_type === 'string' && typeof rate?.purity === 'string',
        ),
      });
    } catch (error) {
      console.error('Error fetching daily gold rates:', error);
      setLoadError(getErrorMessage(error, 'Could not load today’s rates.'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchCurrentRates();
  }, [fetchCurrentRates, refreshKey]);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data } = await api.get('/gold-rates/history');
      setBatches(Array.isArray(data?.batches) ? data.batches : []);
      setHistory(Array.isArray(data?.history) ? data.history : []);
    } catch (error) {
      console.error('Failed to load gold rate history:', error);
      setHistoryError(getErrorMessage(error, 'Could not load rate history.'));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory, refreshKey]);

  const batchPageCount = Math.max(1, Math.ceil(batches.length / HISTORY_PAGE_SIZE));
  const changePageCount = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const visibleBatchPage = Math.min(batchPage, batchPageCount);
  const visibleChangePage = Math.min(changePage, changePageCount);
  const visibleBatches = batches.slice(
    (visibleBatchPage - 1) * HISTORY_PAGE_SIZE,
    visibleBatchPage * HISTORY_PAGE_SIZE,
  );
  const visibleHistory = history.slice(
    (visibleChangePage - 1) * HISTORY_PAGE_SIZE,
    visibleChangePage * HISTORY_PAGE_SIZE,
  );
  const activeRateBatch = current
    ? batches.find(batch => batch.batch_id === current.batch_id || batch.id === current.id)
    : undefined;

  return (
    <View className="flex-1 bg-primary">
      <StatusBar barStyle="light-content" />
      <View className="h-16 flex-row items-center border-b border-[#00382E] bg-primary px-4">
        <Pressable
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40 active:bg-emerald-900/70"
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back to More"
        >
          <Text className="text-xl font-bold text-white">‹</Text>
        </Pressable>
        <View className="flex-1">
          <Text className="text-base font-extrabold tracking-wide text-white">
            Daily Gold Rates
          </Text>
          <Text className="text-[10px] font-medium text-emerald-200">
            Sri Golds Jewellery
          </Text>
        </View>
      </View>

      <SafeAreaView className="flex-1 bg-background" edges={['bottom', 'left', 'right']}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-4 px-4 pb-36 pt-5"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => {
                fetchCurrentRates(true);
              }}
              tintColor="#004D40"
            />
          }
        >
          <View className="rounded-2xl bg-primary p-5 shadow-sm">
            <View className="flex-row items-start justify-between gap-3">
              <View className="flex-1">
                <Text className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                  Today’s applied rate set
                </Text>
                <Text className="mt-2 text-xl font-extrabold text-white">
                  {current ? formatDate(current.rate_date) : 'Precious Metal Rates'}
                </Text>
                {current?.effective_from ? (
                  <Text className="mt-1 text-xs text-emerald-100">
                    Effective {new Date(current.effective_from).toLocaleString()}
                  </Text>
                ) : null}
                {current?.updated_by_name || current?.updated_by ? (
                  <Text className="mt-1 text-xs text-emerald-100">
                    Updated by {current.updated_by_name || `Admin ${current.updated_by}`}
                    {current.updated_at ? ` · ${new Date(current.updated_at).toLocaleString()}` : ''}
                  </Text>
                ) : null}
              </View>
              {current && !isLoading ? (
                <Pressable
                  className="flex-row items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 active:bg-white/20"
                  onPress={() => onEditRate(activeRateBatch ?? current)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit current rate set"
                >
                  <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="m16 4 4 4M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z"
                      stroke="#FFFFFF"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                  <Text className="text-xs font-bold text-white">Edit</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {isLoading ? (
            <View className="gap-3">
              {[0, 1, 2, 3].map(index => (
                <View
                  key={index}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-xs"
                >
                  <View className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                    <AdminSkeleton className="h-4 w-1/3 rounded" />
                  </View>
                  {[0, 1].map(row => (
                    <View
                      key={row}
                      className="flex-row items-center justify-between border-t border-slate-100 px-4 py-3"
                    >
                      <View className="gap-2">
                        <AdminSkeleton className="h-3 w-16 rounded" />
                        <AdminSkeleton className="h-3 w-12 rounded" />
                      </View>
                      <AdminSkeleton className="h-5 w-28 rounded" />
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ) : loadError ? (
            <View className="items-center rounded-2xl border border-red-200 bg-red-50 px-5 py-7">
              <Text className="text-center text-sm font-semibold text-red-700">{loadError}</Text>
              <Pressable
                className="mt-4 rounded-xl bg-primary px-5 py-3"
                onPress={() => {
                  fetchCurrentRates();
                }}
                accessibilityRole="button"
              >
                <Text className="font-bold text-white">Try Again</Text>
              </Pressable>
            </View>
          ) : current?.rates.length ? (
            <>
              {Array.from(
                current.rates.reduce((groups, rate) => {
                  const group = groups.get(rate.metal_type) ?? [];
                  group.push(rate);
                  groups.set(rate.metal_type, group);
                  return groups;
                }, new Map<string, GoldRate[]>()),
              ).map(([metal, unsortedRates]) => {
                const metalRates = metal.toLowerCase() === 'gold'
                  ? [...unsortedRates].sort(compareGoldPurity)
                  : unsortedRates;
                return (
                  <View
                    key={metal}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-xs"
                  >
                    <View className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                      <Text className="text-base font-extrabold text-slate-900">{metal}</Text>
                    </View>
                    {metalRates.map((rate, index) => (
                      <View
                        key={`${rate.metal_type}-${rate.purity}-${rate.rate_unit ?? ''}`}
                        className={`flex-row items-center justify-between px-4 py-3 ${
                          index > 0 ? 'border-t border-slate-100' : ''
                        }`}
                      >
                        <View className="flex-1 pr-3">
                          <Text className="text-sm font-bold text-slate-800">
                            {getRateLabel(rate)}
                          </Text>
                          <Text className="mt-0.5 text-xs text-slate-500">
                            per {rate.rate_unit === 'carat' ? 'carat' : 'gram'}
                          </Text>
                        </View>
                        <Text className="text-base font-extrabold text-primary-dark">
                          {formatAmount(rate.rate_per_unit ?? rate.rate_per_gram)}
                        </Text>
                      </View>
                    ))}
                  </View>
                );
              })}

              <View className="rounded-2xl border border-slate-200 bg-surface p-4">
                <Text className="mb-3 text-sm font-extrabold text-slate-900">
                  Making & wastage charges
                </Text>
                <View className="flex-row justify-between">
                  <Text className="text-sm text-slate-600">Making charge</Text>
                  <Text className="text-sm font-bold text-slate-900">
                    {current.making_charge_type === 'Percentage'
                      ? `${Number(current.making_charge_value ?? 0).toLocaleString('en-IN')}%`
                      : formatAmount(current.making_charge_value)}
                  </Text>
                </View>
                <View className="mt-3 flex-row justify-between border-t border-slate-100 pt-3">
                  <Text className="text-sm text-slate-600">Wastage</Text>
                  <Text className="text-sm font-bold text-slate-900">
                    {Number(current.wastage_percentage ?? 0).toLocaleString('en-IN')}%
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <View className="items-center rounded-2xl border border-slate-200 bg-surface px-5 py-10">
              <Text className="text-base font-bold text-slate-800">No rates configured</Text>
              <Text className="mt-2 text-center text-sm text-slate-500">
                Add today’s rate set to display metal and diamond prices here.
              </Text>
            </View>
          )}
        </ScrollView>

        {!historyOpen ? (
          <View className="px-4 pb-4">
            <Pressable
              onPress={() => setHistoryOpen(true)}
              className="flex-row items-center justify-between rounded-xl border border-slate-200 bg-surface px-4 py-3"
              accessibilityRole="button"
              accessibilityState={{ expanded: false }}
            >
              <View>
                <Text className="text-sm font-extrabold text-slate-900">View Rate History</Text>
                <Text className="mt-0.5 text-[10px] text-slate-500">
                  Rate sets and audited changes
                </Text>
              </View>
              <Text className="text-xl font-bold text-primary">+</Text>
            </Pressable>
          </View>
        ) : null}

        {historyOpen ? (
          <View className="absolute inset-0 z-40 justify-end">
            <Pressable
              className="absolute inset-0 bg-slate-950/50"
              onPress={() => setHistoryOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close rate history"
            />
            <View className="absolute inset-x-0 bottom-0 top-[18%] overflow-hidden rounded-t-[28px] border-t-2 border-[#D6B95E] bg-[#FFFDF7]">
              <View className="flex-row items-center justify-between border-b border-[#E8D39D] px-4 pb-3 pt-4">
                <View className="flex-1 pr-3">
                  <Text className="text-lg font-extrabold text-[#064A36]">Rate history</Text>
                  <Text className="mt-1 text-xs text-slate-500">Rate sets and audited changes</Text>
                </View>
                <Pressable
                  onPress={() => setHistoryOpen(false)}
                  className="h-10 w-10 items-center justify-center rounded-full bg-[#F0EAD9]"
                  accessibilityRole="button"
                  accessibilityLabel="Close rate history"
                >
                  <Text className="text-xl font-bold text-primary">×</Text>
                </Pressable>
              </View>
              <ScrollView
                className="flex-1"
                contentContainerClassName="gap-4 px-4 py-4 pb-24"
                showsVerticalScrollIndicator={false}
              >
            {historyLoading ? (
              <View className="gap-3">
                {[0, 1, 2].map(index => (
                  <View key={index} className="gap-3 rounded-2xl border border-slate-200 bg-surface p-4">
                    <AdminSkeleton className="h-4 w-1/2 rounded" />
                    <AdminSkeleton className="h-3 w-2/3 rounded" />
                    <AdminSkeleton className="h-10 w-full rounded-xl" />
                  </View>
                ))}
              </View>
            ) : historyError ? (
              <View className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <Text className="text-sm font-semibold text-rose-800">{historyError}</Text>
                <Pressable
                  onPress={fetchHistory}
                  className="mt-3 self-start rounded-lg bg-primary px-4 py-2"
                  accessibilityRole="button"
                >
                  <Text className="text-xs font-bold text-white">Try Again</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View className="gap-3">
                  <Text className="text-base font-extrabold text-slate-900">Rate Sets</Text>
                  {visibleBatches.map(batch => (
                    <View key={batch.batch_id || batch.id} className="gap-3 rounded-2xl border border-slate-200 bg-surface p-4">
                      <View className="flex-row items-start justify-between gap-3">
                        <View className="flex-1">
                          <Text className="text-sm font-extrabold text-slate-900">
                            {formatDate(batch.rate_date)} · effective {formatDateTime(batch.effective_from)}
                          </Text>
                          <Text className="mt-1 text-xs text-slate-500">
                            Updated by {batch.updated_by_name || `Admin ${batch.updated_by ?? '—'}`}
                          </Text>
                          <Text className="mt-0.5 text-xs text-slate-500">
                            Last updated {formatDateTime(batch.updated_at)}
                          </Text>
                        </View>
                        <Text className={`rounded-full px-3 py-1 text-[10px] font-bold ${
                          batch.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : batch.status === 'Draft'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}>
                          {batch.status || 'Unknown'}
                        </Text>
                      </View>
                      {batch.status === 'Draft' || batch.status === 'Active' ? (
                        <Pressable
                          onPress={() => onEditRate(batch)}
                          className="self-start rounded-lg bg-emerald-50 px-3 py-2"
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${batch.status?.toLowerCase()} rate set`}
                        >
                          <Text className="text-xs font-bold text-primary-dark">
                            {batch.status === 'Draft' ? 'Edit Draft' : 'Edit Rates'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                  {!batches.length ? (
                    <Text className="rounded-xl border border-slate-200 bg-surface p-4 text-center text-xs text-slate-500">
                      No rate sets found.
                    </Text>
                  ) : null}
                  <HistoryPagination
                    page={visibleBatchPage}
                    pageCount={batchPageCount}
                    onPageChange={setBatchPage}
                  />
                </View>

                <View className="gap-3 border-t border-slate-200 pt-4">
                  <Text className="text-base font-extrabold text-slate-900">Changes</Text>
                  {visibleHistory.map(item => (
                    <View key={item.id} className="gap-2 rounded-2xl border border-slate-200 bg-surface p-4">
                      <Text className="text-xs font-bold text-slate-700">
                        {item.metal_type} {item.purity} · {item.rate_unit === 'carat' ? 'ct' : 'g'}
                      </Text>
                      <Text className="text-[10px] text-slate-500">{formatDateTime(item.changed_at)}</Text>
                      <View className="flex-row flex-wrap gap-3">
                        <Text className="text-xs text-slate-600">
                          Previous: {item.previous_rate == null ? '—' : formatAmount(item.previous_rate)}
                        </Text>
                        <Text className="text-xs font-bold text-slate-800">
                          New: {item.new_rate == null ? '—' : formatAmount(item.new_rate)}
                        </Text>
                      </View>
                      <Text className="text-xs text-slate-600">{item.action} · {item.reason}</Text>
                      <Text className="text-[10px] text-slate-500">
                        By {item.updated_by_name || `Admin ${item.changed_by ?? '—'}`}
                      </Text>
                    </View>
                  ))}
                  {!history.length ? (
                    <Text className="rounded-xl border border-slate-200 bg-surface p-4 text-center text-xs text-slate-500">
                      No rate changes have been recorded.
                    </Text>
                  ) : null}
                  <HistoryPagination
                    page={visibleChangePage}
                    pageCount={changePageCount}
                    onPageChange={setChangePage}
                  />
                </View>
              </>
            )}
              </ScrollView>
            </View>
          </View>
        ) : null}

        <View className={`absolute ${historyOpen ? 'bottom-5' : 'bottom-24'} right-5 z-50 items-end`}>
          <View className="h-14 w-14 items-center justify-center">
            <Animated.View
              pointerEvents="none"
              className="absolute h-14 w-14 rounded-full bg-accent"
              style={{
                opacity: addButtonPulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.35, 0],
                }),
                transform: [
                  {
                    scale: addButtonPulse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 1.22],
                    }),
                  },
                ],
              }}
            />
            <Pressable
              className="h-14 w-14 items-center justify-center rounded-full border-2 border-accent-light bg-primary shadow-lg"
              onPress={onAddRate}
              accessibilityRole="button"
              accessibilityLabel="Add daily gold rates"
            >
              <Text className="text-2xl font-bold text-white">+</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

function HistoryPagination({
  page,
  pageCount,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <View className="flex-row items-center justify-between">
      <Pressable
        onPress={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className="rounded-lg border border-slate-200 bg-surface px-3 py-2 disabled:opacity-40"
        accessibilityRole="button"
        accessibilityLabel="Previous history page"
      >
        <Text className="text-xs font-bold text-slate-700">Previous</Text>
      </Pressable>
      <Text className="text-xs font-bold text-slate-600">Page {page} of {pageCount}</Text>
      <Pressable
        onPress={() => onPageChange(page + 1)}
        disabled={page >= pageCount}
        className="rounded-lg border border-slate-200 bg-surface px-3 py-2 disabled:opacity-40"
        accessibilityRole="button"
        accessibilityLabel="Next history page"
      >
        <Text className="text-xs font-bold text-slate-700">Next</Text>
      </Pressable>
    </View>
  );
}

export default AllGoldRate;