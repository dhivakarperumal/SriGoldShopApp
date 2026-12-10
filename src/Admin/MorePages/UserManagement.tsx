import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import {
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import api from '../../api';
import AdminSkeleton from '../Components/AdminSkeleton';
import AdminStatCard from '../Components/AdminStatCard';

type SourceKey = 'users' | 'loans' | 'orders' | 'bills';
type FilterKey = 'all' | SourceKey;
type DateTarget = 'startDate' | 'endDate';

type CustomerRecord = {
  key: string;
  name: string;
  phone: string;
  email: string;
  status: string;
  record: string;
  date?: string;
  totalAmount?: number;
  paidAmount?: number;
  balanceDue?: number;
  paymentType?: string;
};

type SourceSummary = {
  records: CustomerRecord[];
  statuses: string[];
  customerIds: Array<string | number>;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
};

type UnifiedCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  date?: string;
  sources: Partial<Record<SourceKey, SourceSummary>>;
};

type SourceDefinition = {
  key: SourceKey;
  label: string;
  endpoint: string;
  normalize: (data: unknown) => CustomerRecord[];
};

const SOURCES: SourceDefinition[] = [
  { key: 'users', label: 'Registered Users', endpoint: '/auth/users', normalize: normalizeUsers },
  { key: 'loans', label: 'Loan Customers', endpoint: '/loan-customers', normalize: normalizeLoans },
  { key: 'orders', label: 'Take Order Customers', endpoint: '/tack-orders', normalize: normalizeOrders },
  { key: 'bills', label: 'Billing Customers', endpoint: '/billings', normalize: normalizeBills },
];

const SOURCE_LABELS: Record<SourceKey, string> = {
  users: 'Registered Users',
  loans: 'Loan Customers',
  orders: 'Take Orders',
  bills: 'Billing',
};

const EMPTY_LISTS: Record<SourceKey, CustomerRecord[]> = {
  users: [],
  loans: [],
  orders: [],
  bills: [],
};
const PAGE_SIZE = 8;
type StatTone = 'green' | 'blue' | 'purple' | 'wine' | 'teal';
type StatIcon = 'users' | 'loan' | 'list' | 'fund' | 'check' | 'clock';

function getRecords(data: unknown, label: string): Record<string, unknown>[] {
  let records: unknown[] | null = Array.isArray(data) ? data : null;
  if (!records && typeof data === 'object' && data !== null) {
    const response = data as { users?: unknown; data?: unknown };
    if (Array.isArray(response.users)) records = response.users;
    else if (Array.isArray(response.data)) records = response.data;
  }
  if (!records) throw new Error(`The server returned an invalid ${label} list.`);
  return records.filter(
    (record): record is Record<string, unknown> =>
      typeof record === 'object' && record !== null && !Array.isArray(record),
  );
}

function getObject(value: unknown, label: string): Record<string, unknown> {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError(`${label} contains invalid customer details.`);
  }
  return parsed as Record<string, unknown>;
}

function getCustomerList(value: unknown): Record<string, unknown>[] {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (parsed == null || parsed === '') return [];
  if (!Array.isArray(parsed)) throw new TypeError('A bill contains an invalid customers list.');
  return parsed.filter(
    (customer): customer is Record<string, unknown> =>
      typeof customer === 'object' && customer !== null && !Array.isArray(customer),
  );
}

function getText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function getNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function normalizeUsers(data: unknown): CustomerRecord[] {
  return getRecords(data, 'registered users').map((user, index) => {
    const id = user.id ?? user.user_id;
    return {
      key: String(id ?? `user-${index}`),
      name: getText(user.name) || getText(user.username) || 'Customer',
      phone: getText(user.phone),
      email: getText(user.email),
      status: getText(user.status).toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
      record: `User #${id ?? '—'}`,
      date: getText(user.created_at) || undefined,
    };
  });
}

function normalizeLoans(data: unknown): CustomerRecord[] {
  return getRecords(data, 'loan customers').map((customer, index) => {
    const id = customer.id;
    return {
      key: String(id ?? `loan-${index}`),
      name: getText(customer.full_name) || 'Customer',
      phone: getText(customer.mobile),
      email: getText(customer.email),
      status: getText(customer.kyc_status) || 'Pending KYC',
      record: getText(customer.customer_code) || `Customer #${id ?? '—'}`,
      date: getText(customer.created_at) || undefined,
    };
  });
}

function normalizeOrders(data: unknown): CustomerRecord[] {
  return getRecords(data, 'take orders').map((order, index) => {
    const label = getText(order.order_no) || `#${getText(order.id)}`;
    const customer = getObject(order.customer, `Take order ${label}`);
    const totalAmount = getNumber(order.total_amount);
    const hasBalance = order.balance_due != null && order.balance_due !== '' &&
      Number.isFinite(Number(order.balance_due));
    const hasPaid = order.paid_amount != null && order.paid_amount !== '' &&
      Number.isFinite(Number(order.paid_amount));
    const hasAdvance = order.advance_amount != null && order.advance_amount !== '' &&
      Number.isFinite(Number(order.advance_amount));
    const paidAmount = hasPaid
      ? getNumber(order.paid_amount)
      : hasAdvance
        ? getNumber(order.advance_amount)
        : hasBalance
          ? Math.max(0, totalAmount - Number(order.balance_due))
          : 0;
    const balanceDue = hasBalance
      ? getNumber(order.balance_due)
      : Math.max(0, totalAmount - paidAmount);
    const rawStatus = getText(order.order_status) || 'Order Placed';
    return {
      key: String(order.id ?? `order-${index}`),
      name: getText(customer.name) || 'Customer',
      phone: getText(customer.phone),
      email: getText(customer.email),
      status: rawStatus === 'Bill Completed' ? 'Completed' : rawStatus,
      record: getText(order.order_no) || `Order #${getText(order.id) || '—'}`,
      date: getText(order.created_at) || undefined,
      totalAmount,
      paidAmount,
      balanceDue,
    };
  });
}

function normalizeBills(data: unknown): CustomerRecord[] {
  return getRecords(data, 'billing').flatMap((bill, billIndex) => {
    const customers = getCustomerList(bill.customers);
    const billCustomers = customers.length ? customers : [{ name: 'Guest Customer' }];
    const totalAmount = getNumber(bill.total_amount);
    const paidAmount = Math.min(getNumber(bill.paid_amount), totalAmount);
    const balanceDue = Math.max(0, totalAmount - paidAmount);
    const status = getText(bill.payment_status) ||
      (balanceDue <= 0 ? 'Paid' : paidAmount > 0 ? 'Partially Paid' : 'Unpaid');

    return billCustomers.map((customer, index) => ({
      key: `${getText(bill.id ?? bill.invoice_no) || `bill-${billIndex}`}-${index}`,
      name: getText(customer.name) || 'Customer',
      phone: getText(customer.phone),
      email: getText(customer.email),
      status,
      record: getText(bill.invoice_no) || `Bill #${getText(bill.id) || '—'}`,
      date: getText(bill.created_at) || undefined,
      totalAmount,
      paidAmount,
      balanceDue,
      paymentType: bill.payment_type === 'EXCHANGE_GOLD' ? 'Exchange Gold' : 'Full Payment',
    }));
  });
}

function getIdentityKeys(customer: CustomerRecord): string[] {
  const digits = customer.phone.replace(/\D/g, '');
  const phone = digits.startsWith('91') && digits.length === 12
    ? digits.slice(2)
    : digits.startsWith('0') && digits.length === 11
      ? digits.slice(1)
      : digits;
  const email = customer.email.trim().toLowerCase();
  return [
    phone ? `phone:${phone}` : '',
    email ? `email:${email}` : '',
  ].filter(Boolean);
}

function getUniqueCustomers(
  lists: Record<SourceKey, CustomerRecord[]>,
): UnifiedCustomer[] {
  const groups = new Map<string, UnifiedCustomer>();
  const identityIndex = new Map<string, UnifiedCustomer>();
  let unmatchedIndex = 0;

  (Object.keys(lists) as SourceKey[]).forEach(source => {
    lists[source].forEach(record => {
      const identityKeys = getIdentityKeys(record);
      const group = identityKeys.map(key => identityIndex.get(key)).find(Boolean);
      const id = group?.id || identityKeys[0] || `unmatched:${source}:${unmatchedIndex++}`;
      const customer = group || {
        id,
        name: '',
        phone: '',
        email: '',
        sources: {},
      };
      if (!group) groups.set(id, customer);

      if (!customer.name || customer.name === 'Customer' || customer.name === 'Guest Customer') {
        customer.name = record.name || customer.name;
      }
      customer.phone ||= record.phone;
      customer.email ||= record.email;
      if (record.date && (!customer.date || new Date(record.date) > new Date(customer.date))) {
        customer.date = record.date;
      }

      let summary = customer.sources[source];
      if (!summary) {
        summary = {
          records: [],
          statuses: [],
          customerIds: [],
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
        };
        customer.sources[source] = summary;
      }
      summary.records.push(record);
      if (!summary.statuses.includes(record.status)) summary.statuses.push(record.status);
      if (source === 'loans' && record.key && !summary.customerIds.includes(record.key)) {
        summary.customerIds.push(record.key);
      }
      summary.totalAmount += record.totalAmount || 0;
      summary.paidAmount += record.paidAmount || 0;
      summary.balanceDue += record.balanceDue || 0;
      identityKeys.forEach(key => identityIndex.set(key, customer));
    });
  });

  return [...groups.values()];
}

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
}

function formatCurrency(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseIsoDate(value: string): Date {
  return value ? new Date(`${value}T12:00:00`) : new Date();
}

function getErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string') {
    return error.message;
  }
  return 'Could not load this customer list.';
}

function UserManagement({ onBack }: { onBack: () => void }) {
  const [lists, setLists] = useState(EMPTY_LISTS);
  const [errors, setErrors] = useState<Partial<Record<SourceKey, string>>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [activeSource, setActiveSource] = useState<FilterKey>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isSourcePickerVisible, setIsSourcePickerVisible] = useState(false);
  const [isStatusPickerVisible, setIsStatusPickerVisible] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState<UnifiedCustomer | null>(null);
  const [activeDetailSource, setActiveDetailSource] = useState<'overview' | SourceKey>('overview');
  const [dateRange, setDateRange] = useState({ startDate: '', endDate: '' });
  const [datePickerTarget, setDatePickerTarget] = useState<DateTarget | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      const results = await Promise.all(SOURCES.map(async source => {
        try {
          const { data } = await api.get<unknown>(source.endpoint, {
            params: {
              startDate: dateRange.startDate,
              endDate: dateRange.endDate,
            },
            signal: controller.signal,
          });
          return { source, records: source.normalize(data), error: '' };
        } catch (error) {
          if (!controller.signal.aborted) {
            console.error(`Failed to load ${source.label.toLowerCase()}:`, error);
          }
          return {
            source,
            records: null,
            error: getErrorMessage(error),
          };
        }
      }));

      if (controller.signal.aborted) return;
      const nextLists = { ...EMPTY_LISTS };
      const nextErrors: Partial<Record<SourceKey, string>> = {};
      results.forEach(result => {
        if (result.records) nextLists[result.source.key] = result.records;
        if (result.error) nextErrors[result.source.key] = result.error;
      });
      setLists(nextLists);
      setErrors(nextErrors);
      setLoading(false);
      setRefreshing(false);
    };

    load();
    return () => controller.abort();
  }, [dateRange, refreshKey]);

  const customers = useMemo(() => getUniqueCustomers(lists), [lists]);
  const statusOptions = useMemo(
    () => [...new Set(customers.flatMap(customer =>
      Object.values(customer.sources).flatMap(source => source?.statuses || []),
    ))].sort((a, b) => a.localeCompare(b)),
    [customers],
  );
  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return customers.filter(customer => {
      const matchesSource = activeSource === 'all' || Boolean(customer.sources[activeSource]);
      const matchesStatus = statusFilter === 'all' ||
        Object.values(customer.sources).some(source => source?.statuses.includes(statusFilter));
      const matchesSearch = !query || [
        customer.name,
        customer.phone,
        customer.email,
        ...Object.entries(customer.sources).flatMap(([source, summary]) => [
          SOURCE_LABELS[source as SourceKey],
          ...(summary?.statuses || []),
        ]),
      ].some(value => String(value || '').toLowerCase().includes(query));
      return matchesSource && matchesStatus && matchesSearch;
    });
  }, [activeSource, customers, search, statusFilter]);
  const totalPages = Math.ceil(filteredCustomers.length / PAGE_SIZE);
  const safePage = Math.min(currentPage, Math.max(totalPages, 1));
  const visibleCustomers = filteredCustomers.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );
  const customerCount = (source: SourceKey) =>
    customers.filter(customer => customer.sources[source]).length;
  const activeSourceLabel = activeSource === 'all'
    ? 'All Sources'
    : SOURCES.find(source => source.key === activeSource)?.label || 'All Sources';
  const activeStatusLabel = statusFilter === 'all' ? 'All Statuses' : statusFilter;

  const refreshCustomers = () => {
    setRefreshing(true);
    setRefreshKey(key => key + 1);
  };

  const selectSource = (source: FilterKey) => {
    setActiveSource(source);
    setCurrentPage(1);
  };

  const openDatePicker = (target: DateTarget) => {
    const currentDate = dateRange[target];
    const otherDate = dateRange[target === 'startDate' ? 'endDate' : 'startDate'];
    const pickerOptions = {
      value: parseIsoDate(currentDate),
      mode: 'date' as const,
      minimumDate: target === 'endDate' && otherDate ? parseIsoDate(otherDate) : undefined,
      maximumDate: target === 'startDate' && otherDate ? parseIsoDate(otherDate) : undefined,
      onValueChange: (_event: unknown, date: Date) => {
        setDateRange(current => ({ ...current, [target]: toIsoDate(date) }));
      },
    };
    if (Platform.OS === 'android') DateTimePickerAndroid.open(pickerOptions);
    else setDatePickerTarget(target);
  };

  const showError = activeSource === 'all'
    ? Object.entries(errors).map(([source, message]) => `${SOURCE_LABELS[source as SourceKey]}: ${message}`).join('\n')
    : errors[activeSource];

  return (
    <View className="flex-1 bg-primary">
      <StatusBar barStyle="light-content" />
      <View className="h-16 flex-row items-center border-b border-[#00382E] bg-primary px-4">
        <Pressable
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
          onPress={selectedCustomer ? () => setSelectedCustomer(null) : onBack}
          accessibilityRole="button"
          accessibilityLabel={selectedCustomer ? 'Back to users management' : 'Back to More'}
        >
          <Text className="text-xl font-bold text-white">‹</Text>
        </Pressable>
        <View className="flex-1">
          <Text className="text-base font-extrabold tracking-wide text-white">
            {selectedCustomer ? 'Customer Details' : 'Users Management'}
          </Text>
          <Text className="text-[10px] font-medium text-emerald-200">
            {selectedCustomer?.name || 'Customer directory'}
          </Text>
        </View>
        {!selectedCustomer ? (
          <Pressable
            className="rounded-xl bg-white/10 px-3 py-2"
            onPress={refreshCustomers}
            accessibilityRole="button"
            accessibilityLabel="Refresh customer directory"
          >
            <Text className="text-xs font-bold text-white">{refreshing ? 'Loading…' : 'Refresh'}</Text>
          </Pressable>
        ) : null}
      </View>

      <SafeAreaView className="flex-1 bg-background" edges={['bottom', 'left', 'right']}>
        {selectedCustomer ? (
          <CustomerDetails
            customer={selectedCustomer}
            activeSource={activeDetailSource}
            onChangeSource={setActiveDetailSource}
          />
        ) : (
          <ScrollView
            className="flex-1"
            contentContainerClassName="gap-4 px-4 pb-24 pt-4"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refreshCustomers}
                tintColor="#004D40"
              />
            }
            keyboardShouldPersistTaps="handled"
          >
            {loading ? (
              <View className="flex-row flex-wrap justify-between">
                {[0, 1, 2, 3, 4, 5].map(index => (
                  <AdminSkeleton
                    key={index}
                    className="mb-3 h-[108px] w-[48.5%] rounded-[18px]"
                  />
                ))}
              </View>
            ) : (
              <View className="flex-row flex-wrap justify-between">
                <DirectoryStatCard
                  label="All Customers"
                  value={customers.length}
                  icon="users"
                  tone="green"
                  onPress={() => selectSource('all')}
                />
                <DirectoryStatCard
                  label="Registered Users"
                  value={customerCount('users')}
                  icon="users"
                  tone="blue"
                  onPress={() => selectSource('users')}
                />
                <DirectoryStatCard
                  label="Loan Customers"
                  value={customerCount('loans')}
                  icon="loan"
                  tone="purple"
                  onPress={() => selectSource('loans')}
                />
                <DirectoryStatCard
                  label="Take Order Customers"
                  value={customerCount('orders')}
                  icon="list"
                  tone="teal"
                  onPress={() => selectSource('orders')}
                />
                <DirectoryStatCard
                  label="Billing Customers"
                  value={customerCount('bills')}
                  icon="fund"
                  tone="wine"
                  onPress={() => selectSource('bills')}
                />
                <DirectoryStatCard
                  label="Filtered Customers"
                  value={filteredCustomers.length}
                  icon="list"
                  tone="green"
                  detail="Matching current filters"
                />
              </View>
            )}

            <View className="gap-3 rounded-2xl border border-slate-200 bg-surface p-4">
              <View className="flex-row items-center rounded-xl border border-slate-200 bg-white px-3">
                <Text className="mr-2 text-base text-slate-400">⌕</Text>
                <TextInput
                  className="h-11 flex-1 text-sm text-slate-900"
                  value={search}
                  onChangeText={value => {
                    setSearch(value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search name, phone, email, status..."
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                />
                {search ? (
                  <Pressable onPress={() => setSearch('')} accessibilityLabel="Clear search">
                    <Text className="px-1 text-base text-slate-400">×</Text>
                  </Pressable>
                ) : null}
              </View>

              <View className="flex-row gap-2">
                <FilterDropdown
                  label={activeSourceLabel}
                  accessibilityLabel={`Source filter: ${activeSourceLabel}`}
                  onPress={() => setIsSourcePickerVisible(true)}
                />
                <FilterDropdown
                  label={activeStatusLabel}
                  accessibilityLabel={`Status filter: ${activeStatusLabel}`}
                  onPress={() => setIsStatusPickerVisible(true)}
                />
              </View>

              <View className="flex-row gap-2">
                <DateButton
                  label="From"
                  value={dateRange.startDate}
                  onPress={() => openDatePicker('startDate')}
                />
                <DateButton
                  label="To"
                  value={dateRange.endDate}
                  onPress={() => openDatePicker('endDate')}
                />
                {dateRange.startDate || dateRange.endDate ? (
                  <Pressable
                    className="justify-center rounded-xl border border-slate-200 bg-white px-3"
                    onPress={() => setDateRange({ startDate: '', endDate: '' })}
                    accessibilityRole="button"
                    accessibilityLabel="Clear date range"
                  >
                    <Text className="text-xs font-bold text-slate-600">Clear</Text>
                  </Pressable>
                ) : null}
              </View>
              {datePickerTarget && Platform.OS === 'ios' ? (
                <View className="rounded-xl border border-slate-200 bg-white p-2">
                  <DateTimePicker
                    value={parseIsoDate(dateRange[datePickerTarget])}
                    mode="date"
                    onChange={(_event, date) => {
                      if (date) {
                        setDateRange(current => ({
                          ...current,
                          [datePickerTarget]: toIsoDate(date),
                        }));
                      }
                    }}
                  />
                  <Pressable
                    className="items-center rounded-lg bg-primary py-2"
                    onPress={() => setDatePickerTarget(null)}
                  >
                    <Text className="font-bold text-white">Done</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            {showError ? (
              <View className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                <Text className="text-xs font-semibold leading-5 text-red-700">{showError}</Text>
              </View>
            ) : null}

            {loading ? (
              <View className="gap-3">
                {[0, 1, 2].map(index => (
                  <View
                    key={index}
                    className="rounded-2xl border border-slate-200 bg-[#F0F7F2] p-4"
                  >
                    <View className="flex-row items-start">
                      <AdminSkeleton className="h-12 w-12 rounded-2xl" />
                      <View className="mx-3 h-12 w-[2px] rounded-full bg-slate-100" />
                      <View className="flex-1 gap-2">
                        <AdminSkeleton className="h-4 w-2/3 rounded" />
                        <AdminSkeleton className="h-3 w-1/2 rounded" />
                        <AdminSkeleton className="h-3 w-3/4 rounded" />
                      </View>
                      <AdminSkeleton className="h-6 w-16 rounded-full" />
                    </View>
                    <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-3">
                      <View className="gap-2">
                        <AdminSkeleton className="h-3 w-24 rounded" />
                        <AdminSkeleton className="h-4 w-28 rounded" />
                      </View>
                      <AdminSkeleton className="h-9 w-28 rounded-xl" />
                    </View>
                  </View>
                ))}
              </View>
            ) : visibleCustomers.length ? (
              <View className="gap-3">
                {visibleCustomers.map((customer, index) => (
                  <CustomerCard
                    key={customer.id}
                    customer={customer}
                    index={(safePage - 1) * PAGE_SIZE + index + 1}
                    onPress={() => {
                      setActiveDetailSource('overview');
                      setSelectedCustomer(customer);
                    }}
                  />
                ))}
              </View>
            ) : (
              <View className="items-center rounded-2xl border border-slate-200 bg-surface px-5 py-10">
                <Text className="text-base font-bold text-slate-800">
                  {customers.length ? 'No customers match your filters' : 'No customers found'}
                </Text>
                <Text className="mt-2 text-center text-sm text-slate-500">
                  {customers.length
                    ? 'Try another search or filter.'
                    : Object.keys(errors).length
                      ? 'The customer lists could not be loaded.'
                      : 'Customer records will appear here when available.'}
                </Text>
              </View>
            )}

            {filteredCustomers.length > PAGE_SIZE ? (
              <View className="flex-row items-center justify-between rounded-xl border border-slate-200 bg-surface px-4 py-3">
                <Text className="text-xs text-slate-500">
                  {`${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                    safePage * PAGE_SIZE,
                    filteredCustomers.length,
                  )} of ${filteredCustomers.length}`}
                </Text>
                <View className="flex-row items-center gap-3">
                  <Pressable
                    className="h-9 w-9 items-center justify-center rounded-lg border border-slate-200"
                    onPress={() => setCurrentPage(page => Math.max(1, page - 1))}
                    disabled={safePage <= 1}
                    accessibilityRole="button"
                    accessibilityLabel="Previous customer page"
                  >
                    <Text className="text-lg text-slate-700">‹</Text>
                  </Pressable>
                  <Text className="text-xs font-bold text-slate-600">
                    {safePage} / {totalPages}
                  </Text>
                  <Pressable
                    className="h-9 w-9 items-center justify-center rounded-lg border border-slate-200"
                    onPress={() => setCurrentPage(page => Math.min(totalPages, page + 1))}
                    disabled={safePage >= totalPages}
                    accessibilityRole="button"
                    accessibilityLabel="Next customer page"
                  >
                    <Text className="text-lg text-slate-700">›</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        )}
      </SafeAreaView>

      <Modal
        visible={isSourcePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSourcePickerVisible(false)}
      >
        <ModalBackdrop onClose={() => setIsSourcePickerVisible(false)}>
          <Text className="text-lg font-bold text-slate-900">Select customer source</Text>
          <Text className="mt-1 text-xs text-muted">Choose which customer records to show.</Text>
          <ScrollView className="mt-4 max-h-80">
            {([
              { key: 'all', label: 'All Sources' },
              ...SOURCES.map(source => ({ key: source.key, label: source.label })),
            ] as const).map(option => {
              const isSelected = activeSource === option.key;
              return (
                <FilterOption
                  key={option.key}
                  label={option.label}
                  selected={isSelected}
                  onPress={() => {
                    selectSource(option.key);
                    setIsSourcePickerVisible(false);
                  }}
                />
              );
            })}
          </ScrollView>
        </ModalBackdrop>
      </Modal>

      <Modal
        visible={isStatusPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsStatusPickerVisible(false)}
      >
        <ModalBackdrop onClose={() => setIsStatusPickerVisible(false)}>
          <Text className="text-lg font-bold text-slate-900">Select customer status</Text>
          <Text className="mt-1 text-xs text-muted">Choose which customer statuses to show.</Text>
          <ScrollView className="mt-4 max-h-80">
            {['all', ...statusOptions].map(status => (
              <FilterOption
                key={status}
                label={status === 'all' ? 'All Statuses' : status}
                selected={statusFilter === status}
                onPress={() => {
                  setStatusFilter(status);
                  setCurrentPage(1);
                  setIsStatusPickerVisible(false);
                }}
              />
            ))}
          </ScrollView>
        </ModalBackdrop>
      </Modal>
    </View>
  );
}

function DateButton({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} date: ${value || 'not selected'}`}
    >
      <Text className="text-[10px] font-semibold uppercase text-slate-400">{label}</Text>
      <Text className="mt-0.5 text-xs font-bold text-slate-700">{value || 'Select date'}</Text>
    </Pressable>
  );
}

function FilterDropdown({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="min-h-12 min-w-0 flex-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-surface px-2.5"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Text className="min-w-0 flex-1 text-xs font-semibold text-slate-800" numberOfLines={1}>
        {label}
      </Text>
      <Text className="ml-2 text-sm text-slate-500">⌄</Text>
    </Pressable>
  );
}

function FilterOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`mb-2 flex-row items-center justify-between rounded-xl border px-4 py-3 ${
        selected ? 'border-primary bg-primary/10' : 'border-slate-200 bg-surface'
      }`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text className={`text-sm font-semibold ${selected ? 'text-primary' : 'text-slate-700'}`}>
        {label}
      </Text>
      {selected ? <Text className="font-bold text-primary">✓</Text> : null}
    </Pressable>
  );
}

function ModalBackdrop({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <View className="flex-1 justify-center bg-slate-950/50 px-5">
      <Pressable
        className="absolute inset-0"
        onPress={onClose}
        accessibilityLabel="Close dialog"
      />
      <View className="rounded-2xl bg-surface p-5">{children}</View>
    </View>
  );
}

function DirectoryStatCard({
  label,
  value,
  icon,
  tone,
  detail,
  onPress,
}: {
  label: string;
  value: string | number;
  icon: StatIcon;
  tone: StatTone;
  detail?: string;
  onPress?: () => void;
}) {
  const card = (
    <AdminStatCard
      label={label}
      value={value}
      icon={icon}
      tone={tone}
      fullWidth
      detail={detail}
      accessible={!onPress}
    />
  );
  if (!onPress) return <View className="w-[48.5%]">{card}</View>;

  return (
    <Pressable
      className="w-[48.5%] active:opacity-90"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
    >
      {card}
    </Pressable>
  );
}

function CustomerCard({
  customer,
  index,
  onPress,
}: {
  customer: UnifiedCustomer;
  index: number;
  onPress: () => void;
}) {
  const initials = customer.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0).toUpperCase())
    .join('') || 'C';
  const allStatuses = [...new Set(
    Object.values(customer.sources).flatMap(summary => summary?.statuses || []),
  )];
  const accountStatus = allStatuses.find(status =>
    ['active', 'inactive'].includes(status.toLowerCase()),
  );
  const statuses = allStatuses.filter(status =>
    !['verified', 'active', 'inactive', 'paid', 'partially paid', 'unpaid']
      .includes(status.toLowerCase()),
  );

  return (
    <Pressable
      className="overflow-hidden rounded-2xl border border-[#B6D2C0] bg-[#F0F7F2] shadow-sm active:border-emerald-300"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View details for customer ${index}, ${customer.name}`}
    >
      <View className="p-4">
        <View className="flex-row items-start">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100">
            <Text className="text-xl font-extrabold text-primary">{initials}</Text>
          </View>
          <View className="mx-3 h-12 w-[2px] rounded-full bg-accent" />
          <View className="min-w-0 flex-1">
            <Text className="text-base font-extrabold text-slate-900" numberOfLines={1}>
              {customer.name || 'Customer'}
            </Text>
            {customer.phone ? (
              <View className="mt-1 flex-row items-center">
                <Ionicons name="call-outline" size={14} color="#475569" />
                <Text className="ml-1.5 flex-1 text-xs text-slate-600" numberOfLines={1}>
                  {customer.phone}
                </Text>
              </View>
            ) : null}
            {customer.email ? (
              <View className="mt-1 flex-row items-center">
                <Ionicons name="mail-outline" size={14} color="#475569" />
                <Text className="ml-1.5 flex-1 text-xs text-slate-600" numberOfLines={1}>
                  {customer.email}
                </Text>
              </View>
            ) : null}
            {!customer.phone && !customer.email ? (
              <Text className="mt-1 text-xs text-slate-500">No contact details</Text>
            ) : null}
          </View>
          {accountStatus ? (
            <View className={`ml-2 mt-0.5 rounded-full px-2.5 py-1 ${
              accountStatus.toLowerCase() === 'active' ? 'bg-emerald-100' : 'bg-rose-100'
            }`}>
              <Text className={`text-[10px] font-extrabold ${
                accountStatus.toLowerCase() === 'active' ? 'text-emerald-900' : 'text-rose-800'
              }`}>{accountStatus}</Text>
            </View>
          ) : null}
        </View>

        {statuses.length ? (
          <View className="mt-4 flex-row flex-wrap gap-2">
            {statuses.map(status => (
              <View
                key={status}
                className={`rounded-full px-3 py-1.5 ${
                  status.toLowerCase() === 'active'
                    ? 'bg-emerald-100'
                    : status.toLowerCase().includes('paid')
                      ? 'bg-amber-100'
                      : 'bg-slate-100'
                }`}
              >
                <Text className={`text-[10px] font-bold ${
                  status.toLowerCase() === 'active'
                    ? 'text-emerald-800'
                    : status.toLowerCase().includes('paid')
                      ? 'text-amber-900'
                      : 'text-slate-700'
                }`}>{status}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-3">
          <View>
            <Text className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Latest activity
            </Text>
            <Text className="mt-0.5 text-xs font-bold text-slate-800">{formatDate(customer.date)}</Text>
          </View>
          <View className="rounded-xl bg-primary px-4 py-2.5">
            <Text className="text-xs font-bold text-white">View details</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function CustomerDetails({
  customer,
  activeSource,
  onChangeSource,
}: {
  customer: UnifiedCustomer;
  activeSource: 'overview' | SourceKey;
  onChangeSource: (source: 'overview' | SourceKey) => void;
}) {
  const visibleSources = (Object.keys(customer.sources) as SourceKey[]).filter(
    source => customer.sources[source],
  );
  const selectedSummary = activeSource === 'overview'
    ? null
    : customer.sources[activeSource];
  const records = selectedSummary?.records || [];
  const totalAmount = records.reduce((sum, record) => sum + (record.totalAmount || 0), 0);
  const paidAmount = records.reduce((sum, record) => sum + (record.paidAmount || 0), 0);
  const balanceDue = records.reduce((sum, record) => sum + (record.balanceDue || 0), 0);
  const paidBillCount = records.filter(
    record => record.balanceDue !== undefined && record.balanceDue <= 0,
  ).length;
  const customerStatuses = [...new Set(
    Object.values(customer.sources).flatMap(summary => summary?.statuses || []),
  )];
  const accountStatus = customerStatuses.find(status =>
    ['active', 'inactive'].includes(status.toLowerCase()),
  );

  return (
    <ScrollView className="flex-1" contentContainerClassName="gap-4 px-4 pb-24 pt-4">
      <View className="flex-row flex-wrap justify-between">
        <DirectoryStatCard label="Data Sources" value={visibleSources.length} icon="users" tone="green" />
        <DirectoryStatCard
          label="Customer Records"
          value={visibleSources.reduce((sum, source) => sum + (customer.sources[source]?.records.length || 0), 0)}
          icon="list"
          tone="blue"
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {(['overview', ...visibleSources] as Array<'overview' | SourceKey>).map(source => (
          <Pressable
            key={source}
            className={`rounded-full border px-4 py-2.5 ${
              activeSource === source ? 'border-primary bg-primary' : 'border-slate-200 bg-white'
            }`}
            onPress={() => onChangeSource(source)}
            accessibilityRole="button"
            accessibilityState={{ selected: activeSource === source }}
          >
            <Text className={`text-xs font-bold ${
              activeSource === source ? 'text-white' : 'text-slate-600'
            }`}>{source === 'overview' ? 'Overview' : SOURCE_LABELS[source]}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {activeSource === 'overview' ? (
        <View className="gap-4">
          <CustomerProfileCard customer={customer} accountStatus={accountStatus} />
          <View className="flex-row items-end justify-between px-1">
            <View>
              <Text className="text-base font-extrabold text-slate-900">Activity by source</Text>
              <Text className="mt-0.5 text-xs text-slate-500">Choose a section to see its records.</Text>
            </View>
            <Text className="text-xs font-bold text-emerald-800">{visibleSources.length} sources</Text>
          </View>
          {visibleSources.map(source => {
            const summary = customer.sources[source];
            if (!summary) return null;
            return <CustomerSourceCard
              key={source}
              source={source}
              summary={summary}
              onPress={() => onChangeSource(source)}
            />;
          })}
        </View>
      ) : (
        <View className="gap-3">
          {records.some(record => record.totalAmount !== undefined) ? (
            <View className="flex-row flex-wrap justify-between">
                <DirectoryStatCard label="Total Amount" value={formatCurrency(totalAmount)} icon="fund" tone="green" />
                <DirectoryStatCard label="Total Paid" value={formatCurrency(paidAmount)} icon="check" tone="blue" />
                <DirectoryStatCard label="Balance Due" value={formatCurrency(balanceDue)} icon="clock" tone="wine" />
                {activeSource === 'bills' ? (
                  <DirectoryStatCard label="Paid Bills" value={paidBillCount} icon="check" tone="teal" />
                ) : null}
            </View>
          ) : null}
          <View className="flex-row items-end justify-between px-1">
            <View>
              <Text className="text-base font-extrabold text-slate-900">
                {SOURCE_LABELS[activeSource]}
              </Text>
              <Text className="mt-0.5 text-xs text-slate-500">Customer records and activity</Text>
            </View>
            <Text className="text-xs font-bold text-emerald-800">{records.length} records</Text>
          </View>
          {records.map((record, index) => (
            <View key={`${record.key}-${index}`} className="overflow-hidden rounded-2xl border border-[#B6D2C0] bg-[#F0F7F2] shadow-sm">
              <View className="p-4">
                <View className="flex-row items-start justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="text-sm font-extrabold text-slate-900" numberOfLines={1}>
                      {record.record}
                    </Text>
                    <Text className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                      {SOURCE_LABELS[activeSource]}
                    </Text>
                  </View>
                  <Text className="text-xs font-semibold text-slate-500">{formatDate(record.date)}</Text>
                </View>
                <View className="mt-3 flex-row flex-wrap items-center gap-2">
                  <View className="rounded-full bg-emerald-50 px-3 py-1.5">
                    <Text className="text-[10px] font-bold text-emerald-800">{record.status}</Text>
                  </View>
                  {record.paymentType ? (
                    <Text className="text-xs text-slate-500">{record.paymentType}</Text>
                  ) : null}
                </View>
                {record.totalAmount !== undefined ? (
                  <View className="mt-4 flex-row gap-2 border-t border-slate-100 pt-3">
                    <RecordAmount label="Total" value={record.totalAmount} tone="slate" />
                    <RecordAmount label="Paid" value={record.paidAmount || 0} tone="green" />
                    <RecordAmount label="Due" value={record.balanceDue || 0} tone="amber" />
                  </View>
                ) : null}
              </View>
            </View>
          ))}
          {!records.length ? (
            <View className="rounded-2xl border border-slate-200 bg-surface p-5">
              <Text className="text-sm text-slate-500">No records are available in this section.</Text>
            </View>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

function CustomerProfileCard({
  customer,
  accountStatus,
}: {
  customer: UnifiedCustomer;
  accountStatus?: string;
}) {
  return (
    <View className="overflow-hidden rounded-3xl border border-[#B6D2C0] bg-[#F0F7F2] shadow-sm">
      <View className="p-4">
        <View className="flex-row items-start">
          <View className="h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100">
            <Text className="text-xl font-extrabold text-primary">{getInitials(customer.name)}</Text>
          </View>
          <View className="mx-3 h-14 w-[2px] rounded-full bg-accent" />
          <View className="min-w-0 flex-1">
            <Text className="text-lg font-extrabold text-slate-900" numberOfLines={2}>
              {customer.name || 'Customer'}
            </Text>
            <Text className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              Customer profile
            </Text>
          </View>
          {accountStatus ? (
            <View className={`ml-2 rounded-full px-3 py-1.5 ${
              accountStatus.toLowerCase() === 'active' ? 'bg-emerald-100' : 'bg-rose-100'
            }`}>
              <Text className={`text-[10px] font-extrabold ${
                accountStatus.toLowerCase() === 'active' ? 'text-emerald-900' : 'text-rose-800'
              }`}>{accountStatus}</Text>
            </View>
          ) : null}
        </View>

        <View className="mt-4 gap-2">
          {customer.phone ? (
            <View className="flex-row items-center rounded-xl bg-slate-50 px-3 py-2.5">
              <Ionicons name="call-outline" size={16} color="#047857" />
              <Text className="ml-2 flex-1 text-sm font-medium text-slate-700">{customer.phone}</Text>
            </View>
          ) : null}
          {customer.email ? (
            <View className="flex-row items-center rounded-xl bg-slate-50 px-3 py-2.5">
              <Ionicons name="mail-outline" size={16} color="#047857" />
              <Text className="ml-2 flex-1 text-sm font-medium text-slate-700">{customer.email}</Text>
            </View>
          ) : null}
          {!customer.phone && !customer.email ? (
            <Text className="rounded-xl bg-slate-50 px-3 py-3 text-xs text-slate-500">
              No contact details are available.
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function CustomerSourceCard({
  source,
  summary,
  onPress,
}: {
  source: SourceKey;
  summary: SourceSummary;
  onPress: () => void;
}) {
  const iconName = source === 'users'
    ? 'people-outline'
    : source === 'loans'
      ? 'wallet-outline'
      : source === 'orders'
        ? 'bag-handle-outline'
        : 'receipt-outline';
  const iconColor = source === 'loans' ? '#0369A1' : source === 'orders' ? '#B45309' : '#047857';
  const iconBackground = source === 'loans'
    ? 'bg-sky-50'
    : source === 'orders'
      ? 'bg-amber-50'
      : source === 'bills'
        ? 'bg-violet-50'
        : 'bg-emerald-50';
  const statuses = summary.statuses.filter(status =>
    !['verified', 'active', 'inactive', 'paid', 'partially paid', 'unpaid']
      .includes(status.toLowerCase()),
  );

  return (
    <Pressable
      className="overflow-hidden rounded-2xl border border-[#B6D2C0] bg-[#F0F7F2] p-4 shadow-sm active:border-emerald-300"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View ${summary.records.length} ${SOURCE_LABELS[source]} records`}
    >
      <View className="flex-row items-center">
        <View className={`h-11 w-11 items-center justify-center rounded-xl ${iconBackground}`}>
          <Ionicons name={iconName} size={21} color={iconColor} />
        </View>
        <View className="ml-3 min-w-0 flex-1">
          <Text className="text-sm font-extrabold text-slate-900" numberOfLines={1}>
            {SOURCE_LABELS[source]}
          </Text>
          <Text className="mt-0.5 text-xs text-slate-600">
            {summary.records.length} {summary.records.length === 1 ? 'record' : 'records'}
          </Text>
        </View>
        <Text className="text-xs font-extrabold text-emerald-800">View records</Text>
      </View>

      {statuses.length ? (
        <View className="mt-3 flex-row flex-wrap gap-1.5">
          {statuses.map(status => (
            <View key={status} className="rounded-full bg-slate-100 px-2.5 py-1">
              <Text className="text-[10px] font-semibold text-slate-600">{status}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {source === 'orders' || source === 'bills' ? (
        <View className="mt-4 flex-row gap-2 border-t border-slate-100 pt-3">
          <RecordAmount label="Total" value={summary.totalAmount} tone="slate" />
          <RecordAmount label="Paid" value={summary.paidAmount} tone="green" />
          <RecordAmount label="Due" value={summary.balanceDue} tone="amber" />
        </View>
      ) : null}
    </Pressable>
  );
}

function RecordAmount({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'slate' | 'green' | 'amber';
}) {
  const toneClass = tone === 'green'
    ? 'bg-emerald-50 text-emerald-800'
    : tone === 'amber'
      ? 'bg-amber-50 text-amber-900'
      : 'bg-slate-50 text-slate-700';
  return (
    <View className={`min-w-0 flex-1 rounded-xl px-2.5 py-2 ${toneClass.split(' ')[0]}`}>
      <Text className="text-[10px] font-semibold text-slate-500">{label}</Text>
      <Text className={`mt-0.5 text-xs font-extrabold ${toneClass.split(' ')[1]}`} numberOfLines={1}>
        {formatCurrency(value)}
      </Text>
    </View>
  );
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0).toUpperCase())
    .join('') || 'C';
}

export default UserManagement;
