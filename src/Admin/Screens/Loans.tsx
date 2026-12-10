import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { Alert } from '../../Components/AppAlert';
import Svg, { Path } from 'react-native-svg';
import api from '../../api';
import AdminSkeleton from '../Components/AdminSkeleton';
import { createImageDataUri } from '../../utils/imageData';
import { getProductImageUrl } from '../../utils/productImage';
import PulseFab from '../Componets/PulseFab';
import CreateLoan from '../Loanmanegements/CreateLoan';
import { createLoanPrintHtml, type LoanPrintLanguage } from './loanPrint';
import { printHtmlDocument } from './nativePrint';

type Loan = Record<string, unknown> & {
  id: string | number;
  loan_number?: string;
  customer_name?: string;
  customer_code?: string;
  customer_mobile?: string;
  principal_amount?: number | string;
  outstanding_principal?: number | string;
  interest_rate?: number | string;
  maturity_date?: string;
  loan_date?: string;
  loan_status?: string;
  release_status?: string;
  grace_period_days?: number | string;
  created_at?: string;
};

type LoanListFilter =
  | 'All Loans'
  | 'Overdue Loans'
  | 'Loan Renewal'
  | 'Gold Release'
  | 'Complete Loan'
  | 'Active'
  | 'Suspended'
  | 'Inactive'
  | 'Pending';

const PAGE_SIZE = 10;
const styles = StyleSheet.create({
  iconBadge: {
    borderWidth: 1.5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 7,
    elevation: 5,
  },
});

const LOAN_LIST_FILTERS: LoanListFilter[] = [
  'All Loans',
  'Overdue Loans',
  'Loan Renewal',
  'Gold Release',
  'Complete Loan',
  'Active',
  'Suspended',
  'Inactive',
  'Pending',
];

const getNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown): string =>
  `₹${getNumber(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const formatDate = (value: unknown): string => {
  if (typeof value !== 'string' || !value) return '—';
  const datePart = value.slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(datePart)
    ? new Date(`${datePart}T00:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const getDisplayStatus = (loan: Loan): string => {
  if (loan.release_status === 'Released') return 'Completed';
  if (
    loan.release_status === 'Pending Release' &&
    getNumber(loan.outstanding_principal ?? loan.principal_amount) === 0
  ) {
    return 'Awaiting Gold Release';
  }
  return loan.loan_status || 'Unknown';
};

const getLoanReferenceId = (value: unknown): string | null => {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value === 'object' && value !== null && 'id' in value) {
    const id = (value as { id?: unknown }).id;
    if (typeof id === 'string' || typeof id === 'number') return String(id);
  }
  return null;
};

const isRenewalLoan = (loan: Loan) => {
  if (loan.is_renewal === true) return true;
  const type = String(loan.loan_type ?? loan.renewal_type ?? '').toLowerCase();
  return type.includes('renewal');
};

const LOAN_RENEWAL_REFERENCE_FIELDS = [
  'renewed_from_loan_id',
  'renewal_of_loan_id',
  'original_loan_id',
  'parent_loan_id',
  'previous_loan_id',
  'renewed_from',
  'renewal_of',
] as const;

const getRenewalParentLoanIds = (allLoans: Loan[]): Set<string> => {
  const renewedLoanIds = new Set<string>();
  allLoans.forEach(candidate => {
    const referencedLoanIds = LOAN_RENEWAL_REFERENCE_FIELDS
      .map(field => getLoanReferenceId(candidate[field]))
      .filter((id): id is string => id !== null);
    if (!isRenewalLoan(candidate) && referencedLoanIds.length === 0) return;
    referencedLoanIds.forEach(id => {
      if (id !== String(candidate.id)) renewedLoanIds.add(id);
    });
  });
  return renewedLoanIds;
};

const hasRenewal = (loan: Loan, renewedLoanIds: Set<string>) => {
  if (isRenewalLoan(loan)) return true;
  const status = String(loan.renewal_status ?? '').toLowerCase();
  if (['renewed', 'created', 'completed'].includes(status)) return true;
  if (loan.renewal_id || loan.renewed_loan_id) return true;
  return renewedLoanIds.has(String(loan.id));
};

const getOverdueDays = (loan: Loan, today: Date): number => {
  const datePart = String(loan.maturity_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return 0;
  const [year, month, day] = datePart.split('-').map(Number);
  const gracePeriod = Math.max(0, getNumber(loan.grace_period_days));
  const dueDate = Date.UTC(year, month - 1, day + gracePeriod);
  return Math.max(0, Math.floor((today.getTime() - dueDate) / 86400000));
};

const isOverdueActiveLoan = (loan: Loan, today: Date): boolean =>
  ['active', 'suspended'].includes(String(loan.loan_status || '').toLowerCase()) &&
  String(loan.release_status || '').toLowerCase() !== 'released' &&
  getNumber(loan.outstanding_principal ?? loan.principal_amount) > 0 &&
  getOverdueDays(loan, today) > 0;

const isAwaitingGoldRelease = (loan: Loan) =>
  String(loan.release_status || '').toLowerCase() === 'pending release' &&
  getNumber(loan.outstanding_principal ?? loan.principal_amount) <= 0;

const isRenewalEligible = (loan: Loan, renewedLoanIds: Set<string>) =>
  ['active', 'suspended'].includes(String(loan.loan_status || '').toLowerCase()) &&
  loan.release_status !== 'Released' &&
  getNumber(loan.outstanding_principal ?? loan.principal_amount) > 0 &&
  !hasRenewal(loan, renewedLoanIds);

const matchesLoanListFilter = (
  loan: Loan,
  filter: LoanListFilter,
  renewedLoanIds: Set<string>,
  today: Date,
): boolean => {
  switch (filter) {
    case 'All Loans':
      return true;
    case 'Overdue Loans':
      return isOverdueActiveLoan(loan, today);
    case 'Loan Renewal':
      return isRenewalEligible(loan, renewedLoanIds);
    case 'Gold Release':
      return isAwaitingGoldRelease(loan);
    case 'Complete Loan':
      return String(loan.loan_status || '').toLowerCase() === 'completed';
    default:
      return getDisplayStatus(loan).toLowerCase() === filter.toLowerCase();
  }
};

const getErrorMessage = (error: unknown): string => {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return 'Could not load loans. Please try again.';
};

function Loans({
  onFormVisibilityChange,
  onCreateCustomer,
  onOpenOverdueLoans,
  onOpenLoanRenewal,
  onOpenGoldRelease,
  onOpenCompleteLoan,
  onOpenLoanDetails,
}: {
  onFormVisibilityChange?: (visible: boolean) => void;
  onCreateCustomer?: () => void;
  onOpenOverdueLoans?: () => void;
  onOpenLoanRenewal?: () => void;
  onOpenGoldRelease?: () => void;
  onOpenCompleteLoan?: () => void;
  onOpenLoanDetails?: (loanId: string | number) => void;
}) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [search, setSearch] = useState('');
  const [loanListFilter, setLoanListFilter] = useState<LoanListFilter>('All Loans');
  const [showLoanFilter, setShowLoanFilter] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [deletingLoanId, setDeletingLoanId] = useState<string | number | null>(null);
  const [printingLoanId, setPrintingLoanId] = useState<string | number | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isFabOpen, setIsFabOpen] = useState(false);

  useEffect(() => {
    onFormVisibilityChange?.(isCreateOpen);
    return () => onFormVisibilityChange?.(false);
  }, [isCreateOpen, onFormVisibilityChange]);

  const loadLoans = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError('');
    try {
      const { data } = await api.get('/loans');
      if (!Array.isArray(data)) {
        throw new Error('The server returned an invalid loan list.');
      }
      setLoans(data as Loan[]);
    } catch (loadError) {
      console.error('Failed to load loans:', loadError);
      setError(getErrorMessage(loadError));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadLoans();
  }, [loadLoans]);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }, []);
  const renewedLoanIds = useMemo(() => getRenewalParentLoanIds(loans), [loans]);

  const loanCounts = useMemo(() => {
    const counts = { active: 0, inactive: 0, completed: 0, overdue: 0 };
    loans.forEach(loan => {
      const status = String(loan.loan_status || '').trim().toLowerCase();
      const awaitingRelease = isAwaitingGoldRelease(loan);
      if (status === 'active' && !awaitingRelease) counts.active += 1;
      if (status === 'inactive') counts.inactive += 1;
      if (status === 'completed') counts.completed += 1;
      if (isOverdueActiveLoan(loan, today)) counts.overdue += 1;
    });
    return counts;
  }, [loans, today]);

  const filteredLoans = useMemo(() => {
    const query = search.trim().toLowerCase();
    return loans.filter(loan => {
      const matchesSearch =
        !query ||
        [
          loan.loan_number,
          loan.customer_name,
          loan.customer_code,
          loan.customer_mobile,
        ].some(value => String(value ?? '').toLowerCase().includes(query));
      const matchesFilter = matchesLoanListFilter(loan, loanListFilter, renewedLoanIds, today);
      return matchesSearch && matchesFilter;
    });
  }, [loans, loanListFilter, renewedLoanIds, search, today]);

  const loanFilterCounts = useMemo(() => {
    const counts = new Map<LoanListFilter, number>();
    LOAN_LIST_FILTERS.forEach(filter => {
      counts.set(
        filter,
        loans.filter(loan => matchesLoanListFilter(loan, filter, renewedLoanIds, today)).length,
      );
    });
    return counts;
  }, [loans, renewedLoanIds, today]);

  const selectLoanListFilter = (filter: LoanListFilter) => {
    setShowLoanFilter(false);
    if (filter === 'Overdue Loans' && onOpenOverdueLoans) {
      onOpenOverdueLoans();
      return;
    }
    if (filter === 'Loan Renewal' && onOpenLoanRenewal) {
      onOpenLoanRenewal();
      return;
    }
    if (filter === 'Gold Release' && onOpenGoldRelease) {
      onOpenGoldRelease();
      return;
    }
    if (filter === 'Complete Loan' && onOpenCompleteLoan) {
      onOpenCompleteLoan();
      return;
    }
    setLoanListFilter(filter);
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(filteredLoans.length / PAGE_SIZE));
  const activePage = Math.min(currentPage, totalPages);
  const paginatedLoans = filteredLoans.slice(
    (activePage - 1) * PAGE_SIZE,
    activePage * PAGE_SIZE,
  );

  const changeSearch = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
  };

  const deleteLoan = (loan: Loan) => {
    Alert.alert(
      'Delete loan?',
      `Permanently delete loan ${loan.loan_number || ''}? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingLoanId(loan.id);
            try {
              await api.delete(`/loans/${loan.id}`);
              setLoans(current => current.filter(item => item.id !== loan.id));
              Alert.alert('Loan deleted', `Loan ${loan.loan_number || ''} was deleted.`);
            } catch (deleteError) {
              console.error('Failed to delete loan:', deleteError);
              Alert.alert('Delete failed', getErrorMessage(deleteError));
            } finally {
              setDeletingLoanId(null);
            }
          },
        },
      ],
    );
  };

  const printLoanInLanguage = useCallback(async (
    loanRow: Loan,
    language: LoanPrintLanguage,
  ) => {
    const printJobName = `Loan-${String(loanRow.loan_number || loanRow.id)}-${language === 'ta' ? 'Tamil' : 'English'}`;
    setPrintingLoanId(loanRow.id);
    try {
      const { data } = await api.get(`/loans/${loanRow.id}`);
      const record =
        typeof data === 'object' && data !== null
          ? (data as Record<string, unknown>)
          : null;
      const fullLoan =
        record &&
        typeof record.loan === 'object' &&
        record.loan !== null &&
        !Array.isArray(record.loan)
          ? (record.loan as Record<string, unknown>)
          : record;
      if (!fullLoan || !fullLoan.id) {
        throw new Error('The server returned invalid loan details.');
      }

      let pledgedImageDataUri: string | undefined;
      if (typeof fullLoan.gold_image_url === 'string' && fullLoan.gold_image_url) {
        try {
          const imageUrl =
            getProductImageUrl({ image_url: fullLoan.gold_image_url }) ||
            fullLoan.gold_image_url;
          const { data: imageData, headers } = await api.get(imageUrl, {
            responseType: 'arraybuffer',
          });
          const contentType = String(
            headers?.['content-type'] || 'image/jpeg',
          ).split(';')[0];
          pledgedImageDataUri = createImageDataUri(
            imageData as ArrayBuffer,
            contentType,
          );
        } catch (imageError) {
          console.error('Failed to load pledged gold image for printing:', imageError);
          Alert.alert(
            'Pledged image unavailable',
            'Print the loan agreement without the pledged gold image?',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Print without image',
                onPress: () => {
                  printHtmlDocument(
                    createLoanPrintHtml(fullLoan, undefined, language),
                    printJobName,
                  ).catch(printError => {
                    console.error('Failed to print loan agreement:', printError);
                    Alert.alert(
                      'Could not print loan',
                      getErrorMessage(printError),
                    );
                  });
                },
              },
            ],
          );
          return;
        }
      }

      await printHtmlDocument(
        createLoanPrintHtml(fullLoan, pledgedImageDataUri, language),
        printJobName,
      );
    } catch (printError) {
      console.error('Failed to prepare loan agreement:', printError);
      Alert.alert('Could not print loan', getErrorMessage(printError));
    } finally {
      setPrintingLoanId(null);
    }
  }, []);

  const printLoan = useCallback((loan: Loan) => {
    Alert.alert(
      'Print or save loan agreement',
      'Choose a language. The next screen lets you select an available printer or “Save as PDF”.',
      [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'English',
        onPress: () => {
          printLoanInLanguage(loan, 'en').catch(printError => {
            console.error('Failed to print loan agreement in English:', printError);
          });
        },
      },
      {
        text: 'தமிழ்',
        onPress: () => {
          printLoanInLanguage(loan, 'ta').catch(printError => {
            console.error('Failed to print loan agreement in Tamil:', printError);
          });
        },
      },
      ],
    );
  }, [printLoanInLanguage]);

  const statusClass = (status: string): string => {
    switch (status.toLowerCase()) {
      case 'active':
        return 'bg-emerald-100 text-emerald-800';
      case 'inactive':
        return 'bg-amber-100 text-amber-800';
      case 'suspended':
        return 'bg-rose-100 text-rose-800';
      case 'awaiting gold release':
      case 'gold release':
        return 'bg-amber-100 text-amber-900';
      case 'completed':
      case 'complete loan':
        return 'bg-slate-100 text-slate-700';
      case 'pending':
        return 'bg-sky-100 text-sky-800';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  };

  const summaryCards = [
    { label: 'Total loans', value: loans.length, color: '#E6BF5A', backgroundColor: '#063D32' },
    { label: 'Active', value: loanCounts.active, color: '#E6BF5A', backgroundColor: '#0A3768' },
    { label: 'Inactive', value: loanCounts.inactive, color: '#E6BF5A', backgroundColor: '#4B164E' },
    { label: 'Completed', value: loanCounts.completed, color: '#E6BF5A', backgroundColor: '#123E57' },
    { label: 'Overdue', value: loanCounts.overdue, color: '#E6BF5A', backgroundColor: '#571E38' },
  ];

  if (isCreateOpen) {
    return (
      <CreateLoan
        onCancel={() => setIsCreateOpen(false)}
        onCreated={() => {
          setIsCreateOpen(false);
          loadLoans(true);
        }}
      />
    );
  }

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-24 pt-4"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => { loadLoans(true); }}
            tintColor="#004D40"
            colors={['#004D40']}
          />
        }
      >
        {isLoading ? (
          <View className="gap-1">
            <View className="flex-row justify-between">
              {[0, 1].map(index => (
                <AdminSkeleton
                  key={index}
                  className="mb-3 h-[108px] w-[48.5%] rounded-[18px]"
                />
              ))}
            </View>
            <View className="flex-row justify-between">
              {[0, 1, 2].map(index => (
                <AdminSkeleton
                  key={index}
                  className="mb-3 h-[108px] w-[31.5%] rounded-[18px]"
                />
              ))}
            </View>
          </View>
        ) : (
          <View className="gap-1">
            {[summaryCards.slice(0, 2), summaryCards.slice(2)].map((row, rowIndex) => (
              <View
                key={rowIndex}
                className="flex-row justify-between"
              >
                {row.map(card => (
                  <SummaryCard
                    key={card.label}
                    {...card}
                    widthClass={rowIndex === 0 ? 'w-[48.5%]' : 'w-[31.5%]'}
                  />
                ))}
              </View>
            ))}
          </View>
        )}

        {!isLoading && loanCounts.overdue > 0 ? (
          <View className="gap-1 rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-extrabold text-rose-800">
              {loanCounts.overdue} overdue loan{loanCounts.overdue === 1 ? '' : 's'}
            </Text>
            <Text className="text-xs leading-5 text-rose-700">
              Maturity date and grace period have passed for active loans with an outstanding balance.
            </Text>
          </View>
        ) : null}

        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-center rounded-xl border border-slate-200 bg-slate-50 px-3">
            <Ionicons name="search-outline" size={18} color="#64748B" />
            <TextInput
              className="ml-2 min-h-11 flex-1 text-sm text-slate-800"
              value={search}
              onChangeText={changeSearch}
              placeholder="Search loan number, customer, phone..."
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Search loans"
            />
          </View>
          <Pressable
            onPress={() => setShowLoanFilter(true)}
            className="min-h-12 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5"
            accessibilityRole="button"
            accessibilityLabel={`Loan filter: ${loanListFilter}`}
          >
            <View className="min-w-0 flex-1">
              <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                Loan filter
              </Text>
              <Text className="mt-0.5 text-xs font-semibold text-slate-800" numberOfLines={1}>
                {loanListFilter} · {loanFilterCounts.get(loanListFilter) ?? 0} loans
              </Text>
            </View>
            <Ionicons name="chevron-down-outline" size={17} color="#64748B" />
          </Pressable>
        </View>

        {error ? (
          <View className="gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-semibold text-rose-800">{error}</Text>
            <Pressable
              onPress={() => { loadLoans(); }}
              className="items-center rounded-xl bg-primary px-4 py-3"
              accessibilityRole="button"
            >
              <Text className="text-sm font-bold text-white">Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <View className="gap-3">
            {[0, 1, 2].map(index => (
              <View
                key={index}
                className="gap-3 rounded-3xl border border-[#e8d8b3] bg-[#fffdf8] p-4"
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 gap-2">
                    <AdminSkeleton className="h-3 w-1/3 rounded" />
                    <AdminSkeleton className="h-5 w-1/2 rounded" />
                  </View>
                  <AdminSkeleton className="h-7 w-20 rounded-full" />
                </View>
                <View className="flex-row items-center gap-3">
                  <AdminSkeleton className="h-11 w-11 rounded-xl" />
                  <View className="flex-1 gap-2">
                    <AdminSkeleton className="h-4 w-2/3 rounded" />
                    <AdminSkeleton className="h-3 w-1/2 rounded" />
                  </View>
                </View>
                <View className="flex-row gap-2">
                  <AdminSkeleton className="h-16 flex-1 rounded-xl" />
                  <AdminSkeleton className="h-16 w-[30%] rounded-xl" />
                </View>
                <View className="flex-row items-center justify-between">
                  <AdminSkeleton className="h-9 w-1/2 rounded-xl" />
                  <View className="flex-row gap-2">
                    <AdminSkeleton className="h-10 w-10 rounded-xl" />
                    <AdminSkeleton className="h-10 w-10 rounded-xl" />
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : paginatedLoans.length ? (
          <View className="gap-3">
            {paginatedLoans.map(loan => {
              const status = String(getDisplayStatus(loan));
              const overdue = isOverdueActiveLoan(loan, today);
              const statusBadgeClass = overdue
                ? 'bg-rose-100 text-rose-800'
                : statusClass(status);
              const outstanding = loan.outstanding_principal ?? loan.principal_amount;
              return (
                <View
                  key={loan.id}
                  className="relative overflow-hidden rounded-3xl border border-[#e8d8b3] bg-[#fffdf8] shadow-sm"
                >
                  <View className="absolute bottom-4 left-0 top-4 w-1 rounded-r-full bg-primary" />
                  <View className="gap-3 p-4 pl-5">
                    <View className="flex-row items-center gap-3">
                      <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary">
                        <Ionicons name="document-text-outline" size={20} color="#F2D58A" />
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-[9px] font-extrabold uppercase tracking-[1.5px] text-amber-700">
                          Loan account
                        </Text>
                        <Text className="mt-0.5 text-sm font-black text-[#064a36]" numberOfLines={1}>
                          {loan.loan_number || `Loan #${loan.id}`}
                        </Text>
                        <Text className="mt-0.5 text-[10px] font-medium text-slate-500">
                          {formatDate(loan.loan_date || loan.created_at)}
                        </Text>
                      </View>
                      <Text className={`rounded-full px-2.5 py-1.5 text-[9px] font-extrabold ${statusBadgeClass}`}>
                        {overdue ? 'Overdue' : status}
                      </Text>
                    </View>

                    <View className="flex-row items-center rounded-2xl border border-emerald-100 bg-white p-3">
                      <View className="mr-3 h-11 w-11 items-center justify-center rounded-xl border border-[#e8d8b3] bg-[#f7efd9]">
                        <Text className="text-base font-black text-primary">
                          {String(loan.customer_name || '?').trim().charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-sm font-extrabold text-slate-900" numberOfLines={1}>
                          {loan.customer_name || 'Customer'}
                        </Text>
                        <Text className="mt-1 text-[10px] font-medium text-slate-500" numberOfLines={1}>
                          {loan.customer_code || loan.customer_mobile || 'Customer details unavailable'}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row gap-2">
                      <View className="flex-1 rounded-2xl bg-primary px-3.5 py-3">
                        <Text className="text-[9px] font-extrabold uppercase tracking-wide text-emerald-100">
                          Outstanding balance
                        </Text>
                        <Text className="mt-1 text-lg font-black text-accent-light">
                          {formatCurrency(outstanding)}
                        </Text>
                      </View>
                      <View className="w-[30%] justify-center rounded-2xl border border-[#eee2c7] bg-white px-3 py-3">
                        <Text className="text-[9px] font-extrabold uppercase tracking-wide text-slate-400">
                          Interest
                        </Text>
                        <Text className="mt-1 text-base font-black text-[#064a36]">
                          {getNumber(loan.interest_rate).toFixed(2)}%
                        </Text>
                      </View>
                    </View>

                    <View className={`flex-row items-center gap-2 rounded-xl border px-3 py-2 ${
                      overdue ? 'border-rose-200 bg-rose-50' : 'border-[#eee2c7] bg-white'
                    }`}>
                      <Ionicons
                        name="calendar-outline"
                        size={17}
                        color={overdue ? '#BE123C' : '#80601E'}
                      />
                      <View className="min-w-0 flex-1">
                        <Text className={`text-[9px] font-bold uppercase tracking-wide ${
                          overdue ? 'text-rose-600' : 'text-slate-400'
                        }`}>
                          Maturity date
                        </Text>
                        <Text className={`mt-0.5 text-xs font-extrabold ${
                          overdue ? 'text-rose-800' : 'text-slate-700'
                        }`}>
                          {formatDate(loan.maturity_date)}
                        </Text>
                      </View>
                      {overdue ? (
                        <View className="rounded-full bg-rose-100 px-2.5 py-1">
                          <Text className="text-[9px] font-extrabold text-rose-800">
                            {getOverdueDays(loan, today)} days overdue
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View className="flex-row items-center gap-2 border-t border-[#eee2c7] pt-3">
                      <Pressable
                        onPress={() => onOpenLoanDetails?.(loan.id)}
                        className="min-h-10 flex-1 flex-row items-center justify-center gap-2 rounded-xl bg-primary px-3"
                        accessibilityRole="button"
                        accessibilityLabel={`Open full details for ${loan.loan_number || loan.id}`}
                      >
                        <Ionicons name="eye-outline" size={17} color="#FFFFFF" />
                        <Text className="text-[10px] font-extrabold text-white">View details</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => printLoan(loan)}
                        disabled={printingLoanId === loan.id}
                        className="h-10 w-10 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 disabled:opacity-50"
                        accessibilityRole="button"
                        accessibilityLabel={`Print loan agreement for ${loan.loan_number || loan.id}`}
                        accessibilityHint="Choose English or Tamil, then select an available printer or Save as PDF."
                      >
                        {printingLoanId === loan.id ? (
                          <ActivityIndicator size="small" color="#075985" />
                        ) : (
                          <Ionicons name="print-outline" size={18} color="#075985" />
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => deleteLoan(loan)}
                        disabled={deletingLoanId === loan.id}
                        className="h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 disabled:opacity-50"
                        accessibilityRole="button"
                        accessibilityLabel={`Delete loan ${loan.loan_number || loan.id}`}
                      >
                        {deletingLoanId === loan.id ? (
                          <ActivityIndicator size="small" color="#BE123C" />
                        ) : (
                          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                            <Path
                              d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6"
                              stroke="#BE123C"
                              strokeWidth={1.8}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                        )}
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View className="items-center rounded-2xl border border-slate-200 bg-white px-5 py-10">
            <Text className="text-base font-bold text-slate-800">
              {loans.length ? 'No loans match your filters' : 'No loans created yet'}
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500">
              {loans.length
                ? 'Try another search or status.'
                : 'Loans will appear here after they are created.'}
            </Text>
          </View>
        )}

        {!isLoading && filteredLoans.length > PAGE_SIZE ? (
          <View className="flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-3">
            <Pressable
              onPress={() => setCurrentPage(page => Math.max(1, page - 1))}
              disabled={activePage === 1}
              className={`rounded-lg px-4 py-2 ${activePage === 1 ? 'bg-slate-100' : 'bg-primary'}`}
              accessibilityRole="button"
              accessibilityLabel="Previous loan page"
            >
              <Text className={`text-xs font-bold ${activePage === 1 ? 'text-slate-400' : 'text-white'}`}>
                Previous
              </Text>
            </Pressable>
            <Text className="text-xs font-semibold text-slate-600">
              Page {activePage} of {totalPages}
            </Text>
            <Pressable
              onPress={() => setCurrentPage(page => Math.min(totalPages, page + 1))}
              disabled={activePage === totalPages}
              className={`rounded-lg px-4 py-2 ${activePage === totalPages ? 'bg-slate-100' : 'bg-primary'}`}
              accessibilityRole="button"
              accessibilityLabel="Next loan page"
            >
              <Text className={`text-xs font-bold ${activePage === totalPages ? 'text-slate-400' : 'text-white'}`}>
                Next
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={showLoanFilter}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLoanFilter(false)}
      >
        <View className="flex-1 justify-center bg-slate-950/50 px-5">
          <Pressable
            className="absolute inset-0"
            onPress={() => setShowLoanFilter(false)}
            accessibilityRole="button"
            accessibilityLabel="Close loan filters"
          />
          <View className="max-h-[82%] rounded-2xl bg-white p-5">
            <View className="mb-3 flex-row items-center justify-between">
              <View>
                <Text className="text-base font-extrabold text-slate-900">Select loan filter</Text>
                <Text className="mt-1 text-[10px] text-slate-500">
                  Filter loans or open a loan workflow.
                </Text>
              </View>
              <Pressable
                onPress={() => setShowLoanFilter(false)}
                className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                accessibilityRole="button"
                accessibilityLabel="Close loan filters"
              >
                <Ionicons name="close" size={18} color="#64748B" />
              </Pressable>
            </View>
            <ScrollView className="shrink" nestedScrollEnabled>
              {LOAN_LIST_FILTERS.map(filter => {
                const selected = loanListFilter === filter;
                const count = loanFilterCounts.get(filter) ?? 0;
                return (
                  <Pressable
                    key={filter}
                    onPress={() => selectLoanListFilter(filter)}
                    className={`mb-2 flex-row items-center justify-between rounded-xl border px-4 py-3 ${
                      selected ? 'border-primary bg-primary/10' : 'border-slate-200 bg-white'
                    }`}
                    accessibilityRole="button"
                    accessibilityLabel={`Loan list filter ${filter}`}
                    accessibilityHint={`${count} loans`}
                    accessibilityState={{ selected }}
                  >
                    <Text className={`text-sm font-semibold ${
                      selected ? 'text-primary-dark' : 'text-slate-700'
                    }`}>
                      {filter}
                    </Text>
                    <View className="flex-row items-center gap-2">
                      <View className={`rounded-full px-2.5 py-1 ${
                        selected ? 'bg-primary' : 'bg-slate-100'
                      }`}>
                        <Text className={`text-[10px] font-extrabold ${
                          selected ? 'text-white' : 'text-slate-600'
                        }`}>
                          {count}
                        </Text>
                      </View>
                      {selected ? <Ionicons name="checkmark" size={18} color="#004D40" /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <View className="absolute bottom-4 right-5 z-20">
        {isFabOpen ? (
          <View className="mb-3 gap-2">
            <LoanFabAction
              label="Create customer"
              icon="customer"
              onPress={() => {
                setIsFabOpen(false);
                onCreateCustomer?.();
              }}
            />
            <LoanFabAction
              label="Create loan"
              icon="loan"
              onPress={() => {
                setIsFabOpen(false);
                setIsCreateOpen(true);
              }}
            />
          </View>
        ) : null}
        <PulseFab
          accessibilityLabel={isFabOpen ? 'Close create options' : 'Show create options'}
          expanded={isFabOpen}
          onPress={() => setIsFabOpen(open => !open)}
        />
      </View>
    </View>
  );
}

function LoanFabAction({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: 'customer' | 'loan';
  onPress: () => void;
}) {
  const paths =
    icon === 'customer'
      ? ['M20 21a8 8 0 0 0-16 0', 'M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z']
      : ['M3 7h18v13H3z', 'M7 7V4h10v3', 'M8 12h8', 'M8 16h5'];
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center self-end rounded-full border border-slate-200 bg-white py-2 pl-3 pr-2 shadow-md"
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text className="mr-3 text-xs font-bold text-slate-800">{label}</Text>
      <View className="h-9 w-9 items-center justify-center rounded-full bg-primary">
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          {paths.map(path => (
            <Path
              key={path}
              d={path}
              stroke="#FFFFFF"
              strokeWidth={1.9}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </Svg>
      </View>
    </Pressable>
  );
}

function SummaryCard({
  label,
  value,
  color,
  backgroundColor,
  widthClass,
}: {
  label: string;
  value: number;
  color: string;
  backgroundColor: string;
  widthClass: 'w-[31.5%]' | 'w-[48.5%]';
}) {
  const iconPaths: Record<string, string[]> = {
    'Total loans': ['M3 7h18l-2 12H5L3 7Z', 'M3 7 2 4H1', 'M8 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z', 'M17 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z'],
    Active: ['M12 8v4l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
    Inactive: ['M12 8v4', 'M12 16h.01', 'M10.3 3.9 1.8 18.1A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0Z'],
    Completed: ['M20 6 9 17l-5-5', 'M22 12a10 10 0 1 1-5.8-9.1'],
    Overdue: ['M12 8v4l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  };

  return (
    <View
      className={`relative mb-3 min-h-[108px] ${widthClass} overflow-hidden rounded-[18px] border-2 px-2.5 pb-1.5 pt-2 shadow-lg`}
      style={{ backgroundColor, borderColor: color }}
      accessibilityLabel={`${label}: ${value}`}
      accessible
    >
      <View className="absolute -left-3 -right-3 bottom-0 h-24" pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="0 0 300 96" preserveAspectRatio="none">
          <Path d="M0 64 C52 48 85 80 143 66 C210 49 245 22 300 18 V96 H0Z" fill={color} opacity={0.1} />
          <Path d="M0 78 C58 60 93 92 157 76 C213 62 258 39 300 36 V96 H0Z" fill={color} opacity={0.18} />
          <Path d="M0 90 C72 76 106 98 174 86 C224 76 265 55 300 52 V96 H0Z" fill={color} opacity={0.34} />
        </Svg>
      </View>
      <View className="z-10 min-h-10 flex-row items-center">
        <View className="mr-1.5 h-6 w-1 rounded-full" style={{ backgroundColor: color }} />
        <Text
          className="min-w-0 flex-1 pr-1 text-[11px] font-bold leading-[14px] text-white"
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {label}
        </Text>
        <View
          className="h-10 w-10 shrink-0 items-center justify-center"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View
            className="h-7 w-7 items-center justify-center rounded-lg border"
            style={[
              styles.iconBadge,
              {
                borderColor: color,
                backgroundColor: `${color}35`,
                transform: [{ rotate: '45deg' }],
                shadowColor: color,
              },
            ]}
          >
            <View style={{ transform: [{ rotate: '-45deg' }] }}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                {(iconPaths[label] || []).map(path => (
                  <Path
                    key={path}
                    d={path}
                    stroke={color}
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </Svg>
            </View>
          </View>
          <Svg width={10} height={10} viewBox="0 0 24 24" className="absolute right-1 top-0">
            <Path
              d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2-2.2 8.3-2.2-8.3L1.5 12l8.3-2.2L12 1.5Z"
              fill="#FFF4C2"
            />
          </Svg>
        </View>
      </View>
      <Text
        className="z-10 mt-1 text-[24px] font-extrabold tracking-tight text-white"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value.toLocaleString('en-IN')}
      </Text>
    </View>
  );
}

export default Loans;
