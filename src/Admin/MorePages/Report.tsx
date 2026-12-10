import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import RNFS from 'react-native-fs';
import FileShare from 'react-native-share';
import { Alert } from '../../Components/AppAlert';
import api from '../../api';
import AdminStatCard from '../Components/AdminStatCard';
import AdminSkeleton from '../Components/AdminSkeleton';
import { printHtmlDocument } from '../Screens/nativePrint';
import { bytesToBase64, createXlsxBytes } from '../../utils/xlsxWorkbook';

type ReportType =
  | 'all-loans'
  | 'active-loans'
  | 'pending-loans'
  | 'overdue-loans'
  | 'billing'
  | 'dealers'
  | 'completed-loans';
type ValueType = 'count' | 'currency' | 'date';
type ReportRecord = Record<string, unknown>;

type Metric = { key: string; label: string; type: 'count' | 'currency' };
type Column = { key: string; label: string; type?: ValueType };
type ReportConfig = {
  title: string;
  description: string;
  metrics: Metric[];
  columns: Column[];
};
type ReportResponse = {
  rows: ReportRecord[];
  summary: Record<string, number>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
  companyName?: string;
};
type Filters = {
  search: string;
  startDate: string;
  endDate: string;
  status: string;
  paymentMethod: string;
};
type Props = {
  onBack: () => void;
  onOpenLoanDetails: (loanId: string | number) => void;
};

const PAGE_SIZE = 25;
const LOAN_PAGE_SIZE = 10;
const INITIAL_FILTERS: Filters = {
  search: '',
  startDate: '',
  endDate: '',
  status: '',
  paymentMethod: '',
};

const TABS: { id: ReportType; label: string }[] = [
  { id: 'all-loans', label: 'All Loans' },
  { id: 'active-loans', label: 'Active Loans' },
  { id: 'pending-loans', label: 'Pending Loans' },
  { id: 'overdue-loans', label: 'Overdue Loans' },
  { id: 'billing', label: 'Billing' },
  { id: 'dealers', label: 'Dealers' },
  { id: 'completed-loans', label: 'Completed' },
];

const LOAN_COLUMNS: Column[] = [
  { key: 'loan_number', label: 'Loan ID' },
  { key: 'customer_name', label: 'Customer' },
  { key: 'customer_mobile', label: 'Mobile' },
  { key: 'loan_date', label: 'Loan Date', type: 'date' },
  { key: 'principal_amount', label: 'Loan Amount', type: 'currency' },
  { key: 'interest_amount', label: 'Interest', type: 'currency' },
  { key: 'paid_amount', label: 'Paid', type: 'currency' },
  { key: 'loan_status', label: 'Status' },
];

const REPORTS: Record<ReportType, ReportConfig> = {
  'all-loans': {
    title: 'All Loans',
    description: 'Loan balances and recorded customer collections.',
    metrics: [
      { key: 'loan_count', label: 'Total Loans', type: 'count' },
      { key: 'loan_amount', label: 'Total Loan Amount', type: 'currency' },
      { key: 'paid_amount', label: 'Total Collected', type: 'currency' },
      { key: 'outstanding_amount', label: 'Outstanding', type: 'currency' },
    ],
    columns: LOAN_COLUMNS,
  },
  'active-loans': {
    title: 'Active Loans',
    description: 'Currently active loans with recorded repayments.',
    metrics: [
      { key: 'loan_count', label: 'Active Loan Count', type: 'count' },
      { key: 'loan_amount', label: 'Active Loan Amount', type: 'currency' },
      { key: 'outstanding_amount', label: 'Outstanding Balance', type: 'currency' },
      { key: 'paid_amount', label: 'Total Collection', type: 'currency' },
    ],
    columns: LOAN_COLUMNS,
  },
  'pending-loans': {
    title: 'Pending Loans',
    description: 'Applications in pending or processing states.',
    metrics: [
      { key: 'loan_count', label: 'Pending Loan Count', type: 'count' },
      { key: 'loan_amount', label: 'Pending Loan Amount', type: 'currency' },
    ],
    columns: [
      { key: 'loan_number', label: 'Loan ID' },
      { key: 'customer_name', label: 'Customer' },
      { key: 'customer_mobile', label: 'Mobile' },
      { key: 'loan_date', label: 'Application Date', type: 'date' },
      { key: 'principal_amount', label: 'Loan Amount', type: 'currency' },
      { key: 'loan_status', label: 'Approval Status' },
    ],
  },
  'overdue-loans': {
    title: 'Overdue Loans',
    description: 'Outstanding loans past their recorded maturity date.',
    metrics: [
      { key: 'loan_count', label: 'Overdue Loan Count', type: 'count' },
      { key: 'outstanding_amount', label: 'Overdue Amount', type: 'currency' },
    ],
    columns: [
      { key: 'customer_name', label: 'Customer' },
      { key: 'customer_mobile', label: 'Mobile' },
      { key: 'loan_number', label: 'Loan ID' },
      { key: 'due_date', label: 'Due Date', type: 'date' },
      { key: 'overdue_days', label: 'Overdue Days', type: 'count' },
      { key: 'outstanding_amount', label: 'Outstanding', type: 'currency' },
      { key: 'last_payment_date', label: 'Last Payment', type: 'date' },
    ],
  },
  billing: {
    title: 'Billing Reports',
    description: 'Payment transactions, refunds, and unpaid bill balances.',
    metrics: [
      { key: 'bill_count', label: 'Total Bills', type: 'count' },
      { key: 'billing_amount', label: 'Billing Amount', type: 'currency' },
      { key: 'payments_received', label: 'Payments Received', type: 'currency' },
      { key: 'pending_payments', label: 'Pending Payments', type: 'currency' },
    ],
    columns: [
      { key: 'bill_number', label: 'Bill Number' },
      { key: 'customer_name', label: 'Customer' },
      { key: 'customer_mobile', label: 'Mobile' },
      { key: 'report_date', label: 'Date', type: 'date' },
      { key: 'payment_method', label: 'Method' },
      { key: 'payment_amount', label: 'Payment', type: 'currency' },
      { key: 'payment_status', label: 'Status' },
      { key: 'total_amount', label: 'Bill Total', type: 'currency' },
      { key: 'balance_due', label: 'Balance Due', type: 'currency' },
    ],
  },
  dealers: {
    title: 'Dealer Reports',
    description: 'Dealer account balances, purchases, and overdue invoices.',
    metrics: [
      { key: 'dealer_count', label: 'Total Dealers', type: 'count' },
      { key: 'active_count', label: 'Active Dealers', type: 'count' },
      { key: 'payable_balance', label: 'Total Payables', type: 'currency' },
      { key: 'overdue_amount', label: 'Overdue Invoices', type: 'currency' },
    ],
    columns: [
      { key: 'dealer_code', label: 'Dealer Code' },
      { key: 'name', label: 'Dealer Name' },
      { key: 'category_name', label: 'Category' },
      { key: 'contact_person', label: 'Contact' },
      { key: 'phone', label: 'Phone' },
      { key: 'status', label: 'Status' },
      { key: 'payable_balance', label: 'Payable', type: 'currency' },
      { key: 'purchase_count', label: 'Invoices', type: 'count' },
      { key: 'purchase_total', label: 'Purchases', type: 'currency' },
      { key: 'payment_total', label: 'Payments', type: 'currency' },
      { key: 'outstanding_amount', label: 'Outstanding', type: 'currency' },
      { key: 'overdue_amount', label: 'Overdue', type: 'currency' },
    ],
  },
  'completed-loans': {
    title: 'Completed Loans',
    description: 'Loans settled through the gold-release workflow.',
    metrics: [
      { key: 'loan_count', label: 'Completed Loans', type: 'count' },
      { key: 'loan_amount', label: 'Original Loan Amount', type: 'currency' },
      { key: 'interest_amount', label: 'Interest Collected', type: 'currency' },
      { key: 'paid_amount', label: 'Amount Recovered', type: 'currency' },
    ],
    columns: [
      { key: 'loan_number', label: 'Loan ID' },
      { key: 'customer_name', label: 'Customer' },
      { key: 'loan_date', label: 'Loan Date', type: 'date' },
      { key: 'principal_amount', label: 'Original Amount', type: 'currency' },
      { key: 'interest_amount', label: 'Interest', type: 'currency' },
      { key: 'paid_amount', label: 'Total Paid', type: 'currency' },
      { key: 'completion_date', label: 'Completed', type: 'date' },
      { key: 'final_status', label: 'Status' },
    ],
  },
};

const FILTER_OPTIONS: Record<string, string[]> = {
  loans: ['Active', 'Pending', 'Processing', 'Suspended', 'Inactive', 'Completed'],
  dealers: ['Active', 'Inactive', 'On Hold'],
  billing: ['Received', 'Refunded', 'Pending'],
};
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Other'];
const STAT_TONES = ['green', 'blue', 'purple', 'wine'] as const;

const getMetricIcon = (key: string) => {
  if (key.includes('overdue') || key.includes('outstanding') || key.includes('pending')) return 'alert';
  if (key.includes('paid') || key.includes('payment') || key.includes('collection')) return 'credit';
  if (key.includes('amount') || key.includes('balance') || key.includes('payable')) return 'fund';
  return 'list';
};

const numberValue = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown): string =>
  `₹${numberValue(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const toIsoDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const parseIsoDate = (value: string): Date => {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return new Date();
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day
    ? parsed
    : new Date();
};

const formatDateLabel = (value: string): string => {
  if (!value) return 'Select date';
  return parseIsoDate(value).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const getOverviewIcon = (key: string) => {
  if (key.includes('paid') || key.includes('payment') || key.includes('collection')) return 'cash-outline';
  if (key.includes('outstanding') || key.includes('overdue') || key.includes('pending')) return 'alert-circle-outline';
  if (key.includes('loan') || key.includes('bill') || key.includes('dealer')) return 'wallet-outline';
  return 'stats-chart-outline';
};

const formatValue = (value: unknown, type?: ValueType): string => {
  if (value == null || value === '') return '—';
  if (type === 'currency') return formatCurrency(value);
  if (type === 'date') {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value).slice(0, 10) : date.toLocaleDateString('en-IN');
  }
  if (typeof value === 'number') return value.toLocaleString('en-IN');
  return String(value);
};

function LoanReportCard({
  row,
  reportType,
  onOpenLoanDetails,
}: {
  row: ReportRecord;
  reportType: Exclude<ReportType, 'billing' | 'dealers'>;
  onOpenLoanDetails: (loanId: string | number) => void;
}) {
  const customerValue = recordValue(row, 'customer_name');
  const customerName = customerValue == null || customerValue === ''
    ? 'Customer'
    : String(customerValue);
  const initial = customerName.trim().charAt(0).toUpperCase() || 'C';
  const statusValue = recordValue(row, 'final_status') ?? recordValue(row, 'loan_status');
  const status = String(statusValue ?? ({
    'all-loans': 'Loan',
    'active-loans': 'Active',
    'pending-loans': 'Pending',
    'overdue-loans': 'Overdue',
    'completed-loans': 'Completed',
  }[reportType] ?? 'Loan'));
  const dateKey = row.loan_date != null ? 'loan_date' : 'due_date';
  const amountKey = row.principal_amount != null
    ? 'principal_amount'
    : row.outstanding_amount != null
      ? 'outstanding_amount'
      : 'loan_amount';
  const loanId = row.id ?? row.loan_id;
  const statusTone = status.toLowerCase().includes('overdue')
    ? { container: 'bg-rose-100', text: 'text-rose-800', icon: '#BE123C', iconName: 'alert-circle' as const }
    : status.toLowerCase().includes('pending') || status.toLowerCase().includes('processing')
      ? { container: 'bg-amber-100', text: 'text-amber-800', icon: '#A16207', iconName: 'time' as const }
      : { container: 'bg-[#E8F3D8]', text: 'text-[#075B3A]', icon: '#075B3A', iconName: 'checkmark-circle' as const };
  return (
    <View className="overflow-hidden rounded-[18px] border border-[#F0E2C2] bg-[#FFFCF5] shadow-sm">
      <View className="flex-row items-start justify-between gap-2">
        <View className="rounded-br-[24px] rounded-tl-[18px] bg-[#075B3A] px-4 py-2">
          <Text className="text-xs font-extrabold text-white" numberOfLines={1}>
            {formatValue(recordValue(row, 'loan_number'))}
          </Text>
        </View>
        <View className={`mr-2 mt-1 flex-row items-center gap-1 rounded-full px-2.5 py-1.5 ${statusTone.container}`}>
          <Ionicons name={statusTone.iconName} size={14} color={statusTone.icon} />
          <Text className={`text-[10px] font-bold ${statusTone.text}`} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </View>

      <View className="mx-3 mt-2 flex-row items-center border-b border-[#F0E8D8] pb-2.5">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-[#EAF2D4]">
          <Text className="text-base font-extrabold text-[#075B3A]">{initial}</Text>
        </View>
        <View className="min-w-0 flex-1 gap-1 pl-2.5">
          <Text className="text-xs font-extrabold text-slate-900" numberOfLines={1}>
            {customerName}
          </Text>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="calendar" size={13} color="#075B3A" />
            <Text className="text-[11px] font-medium text-slate-700" numberOfLines={1}>
              {formatValue(recordValue(row, dateKey), 'date')}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="cash-outline" size={13} color="#075B3A" />
            <Text className="text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(recordValue(row, amountKey), 'currency')}
            </Text>
          </View>
        </View>
        <View className="mx-2.5 w-px self-stretch bg-[#EFC77A]" />
        <View className="min-w-0 flex-1 gap-2">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="call" size={13} color="#075B3A" />
            <Text className="flex-1 text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(recordValue(row, 'customer_mobile'))}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="card-outline" size={13} color="#075B3A" />
            <Text className="flex-1 text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(recordValue(row, amountKey), 'currency')}
            </Text>
          </View>
        </View>
      </View>

      <View className="items-end px-3 py-2">
        <Pressable
          onPress={() => {
            if (typeof loanId === 'string' || typeof loanId === 'number') {
              onOpenLoanDetails(loanId);
            }
          }}
          disabled={typeof loanId !== 'string' && typeof loanId !== 'number'}
          className="flex-row items-center gap-1 rounded-full border border-[#C5DDA0] bg-[#F4F8E8] px-3 py-1.5 disabled:opacity-50"
          accessibilityRole="button"
          accessibilityLabel={`View details for ${recordValue(row, 'loan_number') ?? 'loan'}`}
        >
          <Text className="text-[11px] font-bold text-[#075B3A]">View Details</Text>
          <Ionicons name="chevron-forward" size={14} color="#075B3A" />
        </Pressable>
      </View>
    </View>
  );
}

function BusinessReportCard({
  row,
  reportType,
}: {
  row: ReportRecord;
  reportType: 'billing' | 'dealers';
}) {
  const isBilling = reportType === 'billing';
  const name = String(recordValue(row, isBilling ? 'customer_name' : 'name') || (isBilling ? 'Customer' : 'Dealer'));
  const status = String(recordValue(row, isBilling ? 'payment_status' : 'status') || 'Unknown');
  const statusLower = status.toLowerCase();
  const isAlert = statusLower.includes('overdue') || statusLower.includes('refund') || statusLower.includes('inactive');
  const isPending = statusLower.includes('pending') || statusLower.includes('hold');
  const badgeClass = isAlert
    ? 'bg-rose-100 text-rose-800'
    : isPending
      ? 'bg-amber-100 text-amber-800'
      : 'bg-[#E8F3D8] text-[#075B3A]';
  const statusIcon: 'alert-circle' | 'time' | 'checkmark-circle' = isAlert
    ? 'alert-circle'
    : isPending
      ? 'time'
      : 'checkmark-circle';
  const statusColor = isAlert ? '#BE123C' : isPending ? '#A16207' : '#075B3A';
  const identifier = recordValue(row, isBilling ? 'bill_number' : 'dealer_code')
    ?? recordValue(row, isBilling ? 'bill_id' : 'name')
    ?? (isBilling ? 'Bill' : 'Dealer');
  const secondaryLeft = isBilling
    ? formatValue(recordValue(row, 'report_date'), 'date')
    : String(recordValue(row, 'category_name') ?? recordValue(row, 'contact_person') ?? 'Dealer account');
  const leftAmountKey = isBilling ? 'total_amount' : 'payable_balance';
  const rightAmountKey = isBilling
    ? row.payment_amount != null ? 'payment_amount' : 'balance_due'
    : row.outstanding_amount != null ? 'outstanding_amount' : 'overdue_amount';
  const phone = recordValue(row, isBilling ? 'customer_mobile' : 'phone');
  const details = isBilling
    ? [
      { key: 'payment_method', label: 'Method' },
      { key: 'balance_due', label: 'Balance Due', type: 'currency' as const },
    ]
    : [
      { key: 'purchase_count', label: 'Invoices', type: 'count' as const },
      { key: 'purchase_total', label: 'Purchases', type: 'currency' as const },
      { key: 'payment_total', label: 'Payments', type: 'currency' as const },
      { key: 'overdue_amount', label: 'Overdue', type: 'currency' as const },
    ];
  const visibleDetails = details.filter(detail => row[detail.key] != null && row[detail.key] !== '');

  return (
    <View className="overflow-hidden rounded-[18px] border border-[#F0E2C2] bg-[#FFFCF5] shadow-sm">
      <View className="flex-row items-start justify-between gap-2">
        <View className="rounded-br-[24px] rounded-tl-[18px] bg-[#075B3A] px-4 py-2">
          <Text className="text-xs font-extrabold text-white" numberOfLines={1}>
            {formatValue(identifier)}
          </Text>
        </View>
        <View className={`mr-2 mt-1 flex-row items-center gap-1 rounded-full px-2.5 py-1.5 ${badgeClass}`}>
          <Ionicons name={statusIcon} size={14} color={statusColor} />
          <Text className={`text-[10px] font-bold ${isAlert ? 'text-rose-800' : isPending ? 'text-amber-800' : 'text-[#075B3A]'}`} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </View>

      <View className="mx-3 mt-2 flex-row items-center border-b border-[#F0E8D8] pb-2.5">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-[#EAF2D4]">
          <Text className="text-base font-extrabold text-[#075B3A]">
            {name.trim().charAt(0).toUpperCase() || (isBilling ? 'C' : 'D')}
          </Text>
        </View>
        <View className="min-w-0 flex-1 gap-1 pl-2.5">
          <Text className="text-xs font-extrabold text-slate-900" numberOfLines={1}>{name}</Text>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name={isBilling ? 'calendar' : 'business-outline'} size={13} color="#075B3A" />
            <Text className="text-[11px] font-medium text-slate-700" numberOfLines={1}>{secondaryLeft}</Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="cash-outline" size={13} color="#075B3A" />
            <Text className="text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(recordValue(row, leftAmountKey), 'currency')}
            </Text>
          </View>
        </View>
        <View className="mx-2.5 w-px self-stretch bg-[#EFC77A]" />
        <View className="min-w-0 flex-1 gap-2">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="call" size={13} color="#075B3A" />
            <Text className="flex-1 text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(phone)}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="card-outline" size={13} color="#075B3A" />
            <Text className="flex-1 text-[11px] font-bold text-slate-800" numberOfLines={1}>
              {formatValue(recordValue(row, rightAmountKey), 'currency')}
            </Text>
          </View>
        </View>
      </View>

      {visibleDetails.length ? (
        <View className="mx-3 flex-row flex-wrap border-b border-[#F0E8D8] py-1">
          {visibleDetails.map(detail => (
            <View key={detail.key} className="w-1/2 py-1 pr-2">
              <Text className="text-[10px] text-slate-500">{detail.label}</Text>
              <Text className="mt-0.5 text-[11px] font-bold text-slate-800" numberOfLines={1}>
                {formatValue(recordValue(row, detail.key), detail.type)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <View className="h-2" />
    </View>
  );
}

const recordValue = (record: ReportRecord, key: string): unknown => {
  if (key === 'shop') return record.shop ?? '—';
  if (key === 'loan') return record.loan ?? record.loan_number ?? '—';
  if (key === 'final_status') {
    return record.release_status === 'Released' ? 'Completed' : record.loan_status;
  }
  return record[key];
};

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createExcelWorkbook = (
  config: ReportConfig,
  rows: ReportRecord[],
  summary: Record<string, number>,
  companyName?: string,
): Uint8Array => {
  const worksheetRows: unknown[][] = [
    [companyName || 'Gold Shop', config.title],
    ['Summary Metric', 'Value'],
    ...config.metrics.map(metric => [metric.label, numberValue(summary[metric.key])]),
    [],
    config.columns.map(column => column.label),
    ...rows.map(row => config.columns.map(column => {
      const value = recordValue(row, column.key);
      return column.type === 'currency' || column.type === 'count'
        ? numberValue(value)
        : value == null ? '' : String(value);
    })),
  ];
  return createXlsxBytes([{ name: 'Report', rows: worksheetRows }]);
};

const getErrorMessage = (error: unknown): string => {
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return 'Reports could not be loaded. Please try again.';
};

function Report({ onBack, onOpenLoanDetails }: Props) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<ReportType>('all-loans');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(INITIAL_FILTERS);
  const [datePickerTarget, setDatePickerTarget] = useState<'startDate' | 'endDate' | null>(null);
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const config = REPORTS[activeTab];
  const activeTabTitle = TABS.find(tab => tab.id === activeTab)?.label ?? 'Report sections';

  const requestParams = useMemo(() => {
    const dateRangeValid = Boolean(filters.startDate && filters.endDate);
    return {
      type: activeTab,
      page,
      limit: activeTab === 'billing' || activeTab === 'dealers' ? PAGE_SIZE : LOAN_PAGE_SIZE,
      search: filters.search.trim(),
      startDate: dateRangeValid ? filters.startDate : '',
      endDate: dateRangeValid ? filters.endDate : '',
      status: filters.status,
      paymentMethod: filters.paymentMethod,
    };
  }, [activeTab, filters, page]);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const { data } = await api.get<ReportResponse>('/reports', {
          params: requestParams,
          signal: controller.signal,
        });
        if (!Array.isArray(data.rows) || !data.summary || !data.pagination) {
          throw new Error('The reports service returned an invalid response.');
        }
        setReport(data);
      } catch (requestError) {
        if (controller.signal.aborted) return;
        console.error('Could not load reports:', requestError);
        setError(getErrorMessage(requestError));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }, 200);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [requestParams, retryKey]);

  const updateFilter = (key: keyof Filters, value: string) => {
    setPage(1);
    setFilters(current => ({ ...current, [key]: value }));
  };

  const changeTab = (tab: ReportType) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setPage(1);
    setFilters(current => ({ ...current, status: '', paymentMethod: '' }));
  };

  const clearFilters = () => {
    setFilters(INITIAL_FILTERS);
    setDraftFilters(INITIAL_FILTERS);
    setPage(1);
  };

  const openFilters = () => {
    setDraftFilters(filters);
    setDatePickerTarget(null);
    setIsFilterOpen(true);
  };

  const applyFilters = () => {
    setFilters(current => ({ ...current, ...draftFilters, search: current.search }));
    setPage(1);
    setDatePickerTarget(null);
    setIsFilterOpen(false);
  };

  const selectDate = (target: 'startDate' | 'endDate') => {
    const currentValue = draftFilters[target];
    const otherDate = target === 'startDate' ? draftFilters.endDate : draftFilters.startDate;
    const pickerOptions = {
      value: currentValue ? parseIsoDate(currentValue) : new Date(),
      mode: 'date' as const,
      minimumDate: target === 'endDate' && otherDate ? parseIsoDate(otherDate) : undefined,
      maximumDate: target === 'startDate' && otherDate ? parseIsoDate(otherDate) : undefined,
      onValueChange: (_event: unknown, date: Date) => {
        setDraftFilters(current => ({ ...current, [target]: toIsoDate(date) }));
      },
    };
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open(pickerOptions);
    } else {
      setDatePickerTarget(target);
    }
  };

  const loadAllRows = useCallback(async () => {
    const first = await api.get<ReportResponse>('/reports', {
      params: { ...requestParams, page: 1, limit: 100 },
    });
    const allRows = [...first.data.rows];
    const totalPages = Math.max(1, Number(first.data.pagination?.totalPages) || 1);
    for (let currentPage = 2; currentPage <= totalPages; currentPage += 1) {
      const { data } = await api.get<ReportResponse>('/reports', {
        params: { ...requestParams, page: currentPage, limit: 100 },
      });
      allRows.push(...data.rows);
    }
    return { rows: allRows, data: first.data };
  }, [requestParams]);

  const summaryText = useCallback((data: ReportResponse) => {
    const dateRange = filters.startDate && filters.endDate
      ? `${filters.startDate} to ${filters.endDate}`
      : 'All dates';
    return [
      `${data.companyName || 'Gold Shop'} — ${config.title}`,
      `Date range: ${dateRange}`,
      ...config.metrics.map(metric => {
        const value = data.summary[metric.key] ?? 0;
        return `${metric.label}: ${metric.type === 'currency' ? formatCurrency(value) : numberValue(value).toLocaleString('en-IN')}`;
      }),
    ].join('\n');
  }, [config, filters.endDate, filters.startDate]);

  const exportExcel = async () => {
    if (!report || loading || exporting) return;
    setExporting(true);
    try {
      const { rows, data } = await loadAllRows();
      const filename = `${activeTab}-report-${Date.now()}.xlsx`;
      const filePath = `${RNFS.CachesDirectoryPath}/${filename}`;
      const workbook = createExcelWorkbook(config, rows, data.summary, data.companyName);
      await RNFS.writeFile(filePath, bytesToBase64(workbook), 'base64');
      await FileShare.open({
        title: `Share ${config.title} Excel report`,
        subject: `${data.companyName || 'Gold Shop'} — ${config.title}`,
        url: `file://${filePath}`,
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename,
        useInternalStorage: true,
      });
    } catch (exportError) {
      console.error('Could not share Excel report:', exportError);
      Alert.alert('Excel sharing failed', getErrorMessage(exportError));
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async () => {
    if (!report || loading || exporting) return;
    setExporting(true);
    try {
      const { rows, data } = await loadAllRows();
      const metricsHtml = config.metrics.map(metric =>
        `<p><strong>${escapeHtml(metric.label)}:</strong> ${escapeHtml(formatValue(data.summary[metric.key], metric.type))}</p>`,
      ).join('');
      const headerHtml = config.columns.map(column => `<th>${escapeHtml(column.label)}</th>`).join('');
      const bodyHtml = rows.map(row =>
        `<tr>${config.columns.map(column =>
          `<td>${escapeHtml(formatValue(recordValue(row, column.key), column.type))}</td>`,
        ).join('')}</tr>`,
      ).join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        body{font-family:Arial,sans-serif;color:#17211e;padding:20px}h1{color:#064a41}
        .summary{display:flex;flex-wrap:wrap;gap:12px}.summary p{margin:4px 16px 8px 0}
        table{border-collapse:collapse;width:100%;font-size:9px;margin-top:18px}
        th{background:#123b32;color:#fff;text-align:left}th,td{border:1px solid #d7e3dc;padding:6px}
        tr:nth-child(even){background:#f4f9f6}
      </style></head><body><h1>${escapeHtml(data.companyName || 'Gold Shop')}</h1>
        <h2>${escapeHtml(config.title)}</h2><p>${escapeHtml(config.description)}</p>
        <div class="summary">${metricsHtml}</div><table><thead><tr>${headerHtml}</tr></thead>
        <tbody>${bodyHtml}</tbody></table></body></html>`;
      await printHtmlDocument(html, `${activeTab}-report`);
    } catch (exportError) {
      console.error('Could not print report:', exportError);
      Alert.alert('PDF unavailable', getErrorMessage(exportError));
    } finally {
      setExporting(false);
    }
  };

  const shareSummary = async () => {
    if (!report) return;
    try {
      await Share.share({ title: config.title, message: summaryText(report) });
    } catch (shareError) {
      console.error('Could not share report summary:', shareError);
      Alert.alert('Share failed', 'Could not share the report summary.');
    }
  };

  const filterOptions = activeTab === 'dealers'
    ? FILTER_OPTIONS.dealers
    : activeTab === 'billing'
      ? FILTER_OPTIONS.billing
      : activeTab === 'all-loans'
        || activeTab === 'active-loans'
        || activeTab === 'pending-loans'
        || activeTab === 'overdue-loans'
        || activeTab === 'completed-loans'
          ? FILTER_OPTIONS.loans
          : [];
  const hasFilters = Object.values(filters).some(Boolean);
  const activeFilterCount = [filters.startDate, filters.endDate, filters.status, filters.paymentMethod]
    .filter(Boolean).length;
  const pagination = report?.pagination;
  const isLoanReport = activeTab !== 'billing' && activeTab !== 'dealers';
  const overviewMetrics = config.metrics.filter(metric => metric.type === 'currency');
  const visibleOverviewMetrics = overviewMetrics.length ? overviewMetrics : config.metrics;
  const maxOverviewValue = Math.max(
    1,
    ...visibleOverviewMetrics.map(metric => numberValue(report?.summary?.[metric.key])),
  );

  return (
    <View className="flex-1 bg-background">
      <StatusBar barStyle="light-content" />
      <View className="flex-row items-center border-b border-[#00382E] bg-primary px-4 py-3">
        <Pressable
          onPress={onBack}
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
          accessibilityRole="button"
          accessibilityLabel="Back to More"
        >
          <Text className="text-xl font-bold text-white">‹</Text>
        </Pressable>
        <View className="min-w-0 flex-1">
          <Text className="text-base font-extrabold text-white">Reports</Text>
          <Text className="text-[10px] text-emerald-200">Loans, billing and dealer activity</Text>
        </View>
        <Pressable
          onPress={shareSummary}
          disabled={!report || loading}
          className="rounded-xl border border-accent/40 bg-accent/20 px-3 py-2.5 disabled:opacity-50"
          accessibilityRole="button"
          accessibilityLabel="Share report summary"
        >
          <Text className="text-xs font-bold text-accent-light">Share</Text>
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-4 px-4 pb-8 pt-4"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setRetryKey(key => key + 1);
            }}
            tintColor="#004D40"
            colors={['#004D40']}
          />
        }
      >
        <Pressable
          onPress={() => setIsMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open report sections menu"
          className="flex-row items-center rounded-2xl border border-[#E8D39D] bg-[#FFFDF7] p-3.5 shadow-md"
        >
          <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-[#F0E2BD] bg-[#F8F0D8]">
            <Ionicons name="menu-outline" size={23} color="#064A36" />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-[10px] font-bold uppercase tracking-widest text-[#9A8352]">
              Report sections
            </Text>
            <Text className="mt-0.5 text-sm font-extrabold text-[#064A36]">
              {activeTabTitle}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#064A36" />
        </Pressable>

        <View className="flex-row items-center rounded-full border border-[#E8D39D] bg-[#FFFDF7] px-4 py-2 shadow-md">
          <Ionicons name="search-outline" size={21} color="#064A36" />
          <TextInput
            value={filters.search}
            onChangeText={value => updateFilter('search', value)}
            placeholder={activeTab === 'dealers' ? 'Dealer, contact, phone or code' : 'Customer, mobile, loan or bill ID'}
            placeholderTextColor="#718096"
            className="h-11 min-w-0 flex-1 px-3 text-sm text-slate-800"
            accessibilityLabel="Search report"
          />
          <View className="mx-1 h-8 w-px bg-[#E8D39D]" />
          <Pressable
            onPress={openFilters}
            className="relative h-10 w-10 items-center justify-center rounded-full bg-[#F6F0DF]"
            accessibilityRole="button"
            accessibilityLabel="Open report filters"
          >
            <Ionicons name="funnel-outline" size={20} color="#064A36" />
            {activeFilterCount ? (
              <View className="absolute -right-0.5 -top-0.5 h-4 min-w-4 items-center justify-center rounded-full bg-[#D6B95E] px-1">
                <Text className="text-[9px] font-extrabold text-[#064A36]">{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
        {hasFilters ? (
          <View className="-mt-2 flex-row items-center justify-end">
            <Pressable onPress={clearFilters} accessibilityRole="button">
              <Text className="text-xs font-bold text-emerald-800">Clear all filters</Text>
            </Pressable>
          </View>
        ) : null}

        <View className="flex-row gap-2">
          <ActionButton label="PDF / Print" onPress={exportPdf} disabled={!report || loading || exporting} />
          <ActionButton label={exporting ? 'Preparing…' : 'Share Excel'} onPress={exportExcel} disabled={!report || loading || exporting} />
        </View>

        {error ? (
          <View className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-bold text-rose-800">This report could not be loaded.</Text>
            <Text className="mt-1 text-xs leading-5 text-rose-700">{error}</Text>
            <Pressable
              onPress={() => setRetryKey(key => key + 1)}
              className="mt-3 self-start rounded-lg bg-rose-700 px-4 py-2"
              accessibilityRole="button"
            >
              <Text className="text-xs font-bold text-white">Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {loading && !report ? (
          <View className="gap-4">
            <View className="gap-2">
              <AdminSkeleton className="h-5 w-1/3 rounded" />
              <AdminSkeleton className="h-3 w-2/3 rounded" />
            </View>
            <View className="flex-row flex-wrap justify-between">
              {config.metrics.map(metric => (
                <AdminSkeleton
                  key={metric.key}
                  className="mb-3 h-[108px] w-[48.5%] rounded-[18px]"
                />
              ))}
            </View>
            <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <View className="flex-row items-center gap-3 border-b border-slate-100 pb-3">
                <AdminSkeleton className="h-11 w-11 rounded-xl" />
                <View className="flex-1 gap-2">
                  <AdminSkeleton className="h-4 w-1/2 rounded" />
                  <AdminSkeleton className="h-3 w-2/3 rounded" />
                </View>
              </View>
              {[0, 1, 2, 3].map(index => (
                <View key={index} className="flex-row items-center gap-3 py-2">
                  <AdminSkeleton className="h-10 w-10 rounded-xl" />
                  <View className="flex-1 gap-2">
                    <AdminSkeleton className="h-3 w-1/2 rounded" />
                    <AdminSkeleton className="h-4 w-2/3 rounded" />
                    <AdminSkeleton className="h-2 w-full rounded-full" />
                  </View>
                </View>
              ))}
            </View>
            {[0, 1, 2].map(index => (
              <View
                key={index}
                className="gap-3 rounded-2xl border border-slate-200 bg-white p-4"
              >
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1 gap-2">
                    <AdminSkeleton className="h-4 w-1/2 rounded" />
                    <AdminSkeleton className="h-3 w-2/3 rounded" />
                  </View>
                  <AdminSkeleton className="h-5 w-24 rounded-full" />
                </View>
                <View className="flex-row justify-between border-t border-slate-100 pt-3">
                  <View className="gap-2">
                    <AdminSkeleton className="h-3 w-20 rounded" />
                    <AdminSkeleton className="h-4 w-28 rounded" />
                  </View>
                  <AdminSkeleton className="h-4 w-24 rounded" />
                </View>
              </View>
            ))}
          </View>
        ) : report ? (
          <>
            <View>
              <Text className="text-lg font-extrabold text-slate-900">{config.title}</Text>
              <Text className="mt-1 text-xs text-slate-500">{config.description}</Text>
            </View>

            <View className="flex-row flex-wrap justify-between">
              {config.metrics.map((metric, index) => (
                <AdminStatCard
                  key={metric.key}
                  label={metric.label}
                  value={metric.type === 'currency'
                    ? formatCurrency(report.summary[metric.key])
                    : numberValue(report.summary[metric.key])}
                  icon={getMetricIcon(metric.key)}
                  tone={STAT_TONES[index % STAT_TONES.length]}
                  detail={metric.type === 'currency' ? 'Financial summary' : 'Record count'}
                />
              ))}
            </View>

            <View className="rounded-2xl border border-slate-200 bg-white p-3">
              <View className="flex-row items-center gap-3 border-b border-[#F0E4C8] pb-3">
                <View className="h-11 w-11 items-center justify-center rounded-xl bg-[#E8F3D8]">
                  <Ionicons name="stats-chart" size={23} color="#075B3A" />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-extrabold text-[#064A36]">Report Overview</Text>
                  <Text className="mt-0.5 text-xs text-slate-600">Financial summary at a glance</Text>
                </View>
                <Ionicons name="leaf-outline" size={25} color="#A3C878" />
              </View>
              <View className="mt-1 gap-1">
                {visibleOverviewMetrics.map((metric, index) => {
                  const amount = numberValue(report.summary[metric.key]);
                  const width = `${Math.max(amount > 0 ? 3 : 0, (amount / maxOverviewValue) * 100)}%` as `${number}%`;
                  const palette = [
                    { icon: '#075B3A', fill: '#08794D' },
                    { icon: '#C69218', fill: '#E4A91B' },
                    { icon: '#075B3A', fill: '#08794D' },
                    { icon: '#A87416', fill: '#D09A24' },
                  ][index % 4];
                  return (
                    <View key={metric.key} className="flex-row items-center gap-2.5 py-2">
                      <View className="h-10 w-10 items-center justify-center rounded-xl bg-[#EEF4DF]">
                        <Ionicons name={getOverviewIcon(metric.key)} size={24} color={palette.icon} />
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-xs font-medium text-[#315D4A]" numberOfLines={1}>
                          {metric.label}
                        </Text>
                        <Text className="mt-0.5 text-base font-extrabold text-[#102D23]" numberOfLines={1}>
                          {metric.type === 'currency' ? formatCurrency(amount) : amount.toLocaleString('en-IN')}
                        </Text>
                        <View className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#F0EFE5]">
                          <View
                            className="h-full rounded-full"
                            style={{ width, backgroundColor: palette.fill }}
                          />
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            <View>
              <View className="mb-3 flex-row items-start justify-between gap-2">
                <View className="min-w-0 flex-1">
                  <Text className="text-base font-extrabold text-slate-900">{config.title} report</Text>
                  <Text className="mt-1 text-xs text-slate-500">
                    {pagination?.total ?? 0} matching records
                  </Text>
                </View>
                {loading ? <AdminSkeleton className="h-4 w-4 rounded-full" /> : null}
              </View>

              {loading ? (
                <View className="gap-3">
                  {[0, 1, 2].map(index => (
                    <View
                      key={index}
                      className="gap-3 rounded-2xl border border-slate-200 bg-white p-4"
                    >
                      <AdminSkeleton className="h-4 w-1/2 rounded" />
                      <AdminSkeleton className="h-3 w-2/3 rounded" />
                      <View className="flex-row justify-between border-t border-slate-100 pt-3">
                        <AdminSkeleton className="h-3 w-1/3 rounded" />
                        <AdminSkeleton className="h-4 w-20 rounded" />
                      </View>
                    </View>
                  ))}
                </View>
              ) : report.rows.length ? (
                <View className="gap-3">
                  {report.rows.map((row, rowIndex) => {
                    const rowTitle = activeTab === 'dealers'
                      ? recordValue(row, 'name')
                      : activeTab === 'billing'
                        ? recordValue(row, 'bill_number')
                        : recordValue(row, 'loan_number');
                    const rowId = String(row.id ?? row.bill_id ?? row.transaction_id ?? row.dealer_code ?? rowTitle ?? rowIndex);
                    if (isLoanReport) {
                      return (
                        <LoanReportCard
                          key={`${rowId}-${rowIndex}`}
                          row={row}
                          reportType={activeTab}
                          onOpenLoanDetails={onOpenLoanDetails}
                        />
                      );
                    }
                    return (
                      <BusinessReportCard
                        key={`${rowId}-${rowIndex}`}
                        row={row}
                        reportType={activeTab}
                      />
                    );
                  })}
                </View>
              ) : (
                <View className="items-center rounded-xl bg-slate-50 px-3 py-8">
                  <Text className="text-sm font-bold text-slate-700">No matching records</Text>
                  <Text className="mt-1 text-xs text-slate-500">Adjust or clear the filters to see available data.</Text>
                </View>
              )}

              <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-4">
                <Text className="text-xs font-semibold text-slate-500">
                  Page {pagination?.page ?? page} of {pagination?.totalPages ?? 1}
                </Text>
                <View className="flex-row gap-2">
                  <Pressable
                    disabled={page <= 1 || loading}
                    onPress={() => setPage(current => Math.max(1, current - 1))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40"
                    accessibilityRole="button"
                    accessibilityLabel="Previous report page"
                  >
                    <Text className="text-xs font-bold text-slate-700">Previous</Text>
                  </Pressable>
                  <Pressable
                    disabled={page >= (pagination?.totalPages ?? 1) || loading}
                    onPress={() => setPage(current => current + 1)}
                    className="rounded-lg border border-primary bg-primary px-3 py-2 disabled:opacity-40"
                    accessibilityRole="button"
                    accessibilityLabel="Next report page"
                  >
                    <Text className="text-xs font-bold text-white">Next</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </>
        ) : null}
      </ScrollView>
      <Modal
        visible={isFilterOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          setDatePickerTarget(null);
          setIsFilterOpen(false);
        }}
      >
        <View className="flex-1 justify-end bg-[#05291F]/60">
          <Pressable
            onPress={() => {
              setDatePickerTarget(null);
              setIsFilterOpen(false);
            }}
            className="absolute inset-0"
            accessibilityRole="button"
            accessibilityLabel="Close report filters"
          />
          <View
            className="max-h-[88%] rounded-t-[28px] border-t-2 border-[#D6B95E] bg-[#FFFDF7] px-5 pt-3"
            style={{ paddingBottom: Math.max(insets.bottom, 16) + 16 }}
          >
            <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-[#D9CEB0]" />
            <View className="mb-4 flex-row items-center justify-between">
              <View>
                <Text className="text-lg font-extrabold text-[#064A36]">Filter reports</Text>
                <Text className="mt-1 text-xs text-slate-500">Choose dates and refine results</Text>
              </View>
              <Pressable
                onPress={() => {
                  setDatePickerTarget(null);
                  setIsFilterOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Close filters"
                className="h-10 w-10 items-center justify-center rounded-full bg-[#F0EAD9]"
              >
                <Ionicons name="close" size={22} color="#064A36" />
              </Pressable>
            </View>

            <ScrollView
              className="shrink"
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-5 pb-4"
            >
              <View>
                <Text className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Date range
                </Text>
                <View className="flex-row gap-3">
                  {([
                    { key: 'startDate', label: 'From' },
                    { key: 'endDate', label: 'To' },
                  ] as const).map(item => (
                    <Pressable
                      key={item.key}
                      onPress={() => selectDate(item.key)}
                      className="min-w-0 flex-1 rounded-xl border border-[#E8D39D] bg-white p-3"
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${item.label.toLowerCase()} date`}
                    >
                      <Text className="text-[10px] font-bold uppercase tracking-wide text-[#9A8352]">
                        {item.label}
                      </Text>
                      <View className="mt-2 flex-row items-center justify-between gap-2">
                        <Text className="flex-1 text-sm font-bold text-[#064A36]" numberOfLines={1}>
                          {formatDateLabel(draftFilters[item.key])}
                        </Text>
                        <Ionicons name="calendar-outline" size={18} color="#064A36" />
                      </View>
                    </Pressable>
                  ))}
                </View>
                {Boolean(draftFilters.startDate) !== Boolean(draftFilters.endDate) ? (
                  <Text className="mt-2 text-[11px] text-amber-700">Select both dates to apply a date range.</Text>
                ) : null}
                {Platform.OS === 'ios' && datePickerTarget ? (
                  <View className="mt-3 overflow-hidden rounded-xl border border-[#E8D39D] bg-white">
                    <DateTimePicker
                      value={draftFilters[datePickerTarget]
                        ? parseIsoDate(draftFilters[datePickerTarget])
                        : new Date()}
                      mode="date"
                      display="inline"
                      locale="en-IN"
                      accentColor="#064A36"
                      minimumDate={datePickerTarget === 'endDate' && draftFilters.startDate
                        ? parseIsoDate(draftFilters.startDate)
                        : undefined}
                      maximumDate={datePickerTarget === 'startDate' && draftFilters.endDate
                        ? parseIsoDate(draftFilters.endDate)
                        : undefined}
                      onValueChange={(_event, date) => {
                        setDraftFilters(current => ({
                          ...current,
                          [datePickerTarget]: toIsoDate(date),
                        }));
                      }}
                    />
                    <Pressable
                      onPress={() => setDatePickerTarget(null)}
                      className="self-end px-4 pb-3"
                      accessibilityRole="button"
                    >
                      <Text className="text-xs font-extrabold text-emerald-800">Done</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>

              {filterOptions.length ? (
                <View>
                  <Text className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    {activeTab === 'dealers' ? 'Dealer status' : activeTab === 'billing' ? 'Payment status' : 'Loan status'}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {['', ...filterOptions].map(status => {
                      const selected = draftFilters.status === status;
                      return (
                        <Pressable
                          key={status || 'all-statuses'}
                          onPress={() => setDraftFilters(current => ({ ...current, status }))}
                          className={`rounded-full border px-3 py-2.5 ${selected ? 'border-primary bg-primary' : 'border-slate-200 bg-white'}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text className={`text-xs font-semibold ${selected ? 'text-white' : 'text-slate-600'}`}>
                            {status || 'All statuses'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {activeTab === 'billing' ? (
                <View>
                  <Text className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Payment method
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {['', ...PAYMENT_METHODS].map(method => {
                      const selected = draftFilters.paymentMethod === method;
                      return (
                        <Pressable
                          key={method || 'all-methods'}
                          onPress={() => setDraftFilters(current => ({ ...current, paymentMethod: method }))}
                          className={`rounded-full border px-3 py-2.5 ${selected ? 'border-primary bg-primary' : 'border-slate-200 bg-white'}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text className={`text-xs font-semibold ${selected ? 'text-white' : 'text-slate-600'}`}>
                            {method || 'All methods'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </ScrollView>

            <View className="flex-row gap-3 border-t border-[#F0E4C8] pt-4">
              <Pressable
                onPress={() => {
                  clearFilters();
                  setIsFilterOpen(false);
                }}
                className="flex-1 items-center rounded-xl border border-[#D8C99F] bg-white py-3"
                accessibilityRole="button"
              >
                <Text className="text-sm font-bold text-slate-700">Clear</Text>
              </Pressable>
              <Pressable
                onPress={applyFilters}
                disabled={Boolean(draftFilters.startDate) !== Boolean(draftFilters.endDate)}
                className="flex-[1.4] items-center rounded-xl bg-[#064A36] py-3 disabled:opacity-40"
                accessibilityRole="button"
              >
                <Text className="text-sm font-extrabold text-white">Apply filters</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {isMenuOpen ? (
        <View className="absolute inset-0 z-30 flex-row">
          <Pressable
            onPress={() => setIsMenuOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close report sections menu"
            className="absolute inset-0 bg-[#05291F]/60"
          />
          <View className="h-full w-72 max-w-[85%] border-r-2 border-[#D6B95E] bg-[#FFFCF5] shadow-2xl">
            <View className="border-b border-[#CDA94F] bg-[#064A36] px-5 pb-5 pt-6">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-[10px] font-bold uppercase tracking-widest text-emerald-100">
                    Report menu
                  </Text>
                  <Text className="mt-1 text-lg font-extrabold text-white">Sections</Text>
                </View>
                <Pressable
                  onPress={() => setIsMenuOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close report menu"
                  className="h-10 w-10 items-center justify-center rounded-xl bg-white/15"
                >
                  <Text className="text-2xl font-light text-[#F2D58A]">×</Text>
                </Pressable>
              </View>
              <Text className="mt-3 text-xs text-emerald-100" numberOfLines={1}>
                {activeTabTitle}
              </Text>
            </View>
            <ScrollView className="flex-1" contentContainerClassName="gap-1 p-3">
              {TABS.map((tab, index) => {
                const selected = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      changeTab(tab.id);
                      setIsMenuOpen(false);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    className={`flex-row items-center rounded-xl border px-3 py-3.5 ${
                      selected ? 'border-[#E8D39D] bg-[#F6F0DF]' : 'border-transparent bg-[#FFFCF5]'
                    }`}
                  >
                    <View
                      className={`mr-3 h-9 w-9 items-center justify-center rounded-xl ${
                        selected ? 'bg-[#064A36]' : 'bg-[#F0EAD9]'
                      }`}
                    >
                      <Text className={`text-xs font-extrabold ${selected ? 'text-white' : 'text-slate-500'}`}>
                        {String(index + 1).padStart(2, '0')}
                      </Text>
                    </View>
                    <Text className={`flex-1 text-sm font-bold ${selected ? 'text-primary' : 'text-slate-700'}`}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className="flex-1 items-center rounded-xl border border-emerald-800 bg-emerald-800 px-3 py-3 disabled:opacity-50"
      accessibilityRole="button"
    >
      <Text className="text-xs font-bold text-white">{label}</Text>
    </Pressable>
  );
}

export default Report;
