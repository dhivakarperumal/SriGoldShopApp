import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import RNFS from 'react-native-fs';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { Alert } from '../../Components/AppAlert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, saveDocuments, types } from '@react-native-documents/picker';
import api, { API_BASE_URL } from '../../api';
import { getProductImageUrl } from '../../utils/productImage';
import AdminStatCard from '../Components/AdminStatCard';
import AdminSkeleton from '../Components/AdminSkeleton';
import PulseFab from '../Componets/PulseFab';
import {
  DEFAULT_RECEIPT_SETTINGS,
  normalizeReceiptSettings,
} from '../MorePages/receiptSettings';
import { createBillPrintHtml } from './billPrint';
import { printHtmlDocument } from './nativePrint';
import { getBillImportEntries, getBillImportRowsFromExport } from './billingImport';
import { base64ToBytes, bytesToBase64, createXlsxBytes, readXlsxRows } from '../../utils/xlsxWorkbook';

type RecordValue = Record<string, unknown>;
type Product = RecordValue & {
  id: string | number;
  name: string;
  category?: string;
  purity?: string;
  metal_type?: string;
  status?: string;
  total_stock?: number | string;
  mrp?: number | string;
  offer_price?: number | string;
  final_selling_price?: number | string;
  gold_rate_per_gram?: number | string;
  rate_unit?: string;
};
type Customer = {
  customer_id?: string | number;
  name: string;
  phone: string;
  email: string;
  address: string;
};
type SavedCustomer = RecordValue & {
  id: string | number;
  full_name?: string;
  name?: string;
  mobile?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
};
type BillProduct = RecordValue & {
  product_id?: string | number;
  product_name?: string;
  product_name_ta?: string;
  product_name_id?: string | number;
  manual_entry?: boolean;
  price?: number | string;
  category?: string;
  purity?: string;
  metal_type?: string;
  gross_weight?: unknown;
  stone_weight?: unknown;
  net_gold_weight?: unknown;
  making_charge_type?: unknown;
  making_charge?: unknown;
  wastage_type?: unknown;
  wastage?: unknown;
  rate_per_gram?: unknown;
  rate_unit?: string;
  images?: unknown;
  image_url?: string;
  quantity?: number;
};
type BillingProductName = {
  id: string | number;
  name_en: string;
  name_ta: string;
  status: 'Active' | 'Inactive';
};
type ManualProductForm = {
  product_name_id: string;
  category: string;
  metal_type: string;
  purity: string;
  gross_weight: string;
  stone_weight: string;
  making_charge_type: 'Percentage' | 'Fixed Amount';
  making_charge: string;
  wastage_type: 'Percentage' | 'Grams';
  wastage: string;
  rate_per_gram: string;
};
type ExchangeItem = {
  product_name: string;
  category: string;
  metal_type: string;
  purity: string;
  weight: string;
  wastage_weight: string;
  rate_per_unit: string;
  rate_unit: string;
};
type Bill = RecordValue & {
  id: string | number;
  invoice_no?: string;
  customers?: unknown;
  products?: unknown;
  exchanges?: unknown;
  payment_type?: string;
  total_amount?: number | string;
  paid_amount?: number | string;
  balance_due?: number | string;
  sub_total?: number | string;
  gst_amount?: number | string;
  discount_amount?: number | string;
  created_at?: string;
};
type GoldRate = {
  metal_type: string;
  purity: string;
  rate_per_unit?: number | string;
  rate_per_gram?: number | string;
  rate_unit?: string;
};
type ProductCategory = { name: string; status?: string };
type BillingMetal = { name: string; purity?: string | string[]; status?: string };
type FundAccount = { id: string | number; name: string; is_active?: boolean };
type PaymentForm = {
  bill: Bill;
  payment_kind: 'PAYMENT' | 'REFUND';
  amount: string;
  account_id: string;
  payment_method: string;
  payment_date: string;
  reference_number: string;
};

const PAGE_SIZE = 100;
const EMPTY_CUSTOMER: Customer = { name: '', phone: '', email: '', address: '' };
const EMPTY_MANUAL_PRODUCT: ManualProductForm = {
  product_name_id: '',
  category: '',
  metal_type: 'Gold',
  purity: '22K',
  gross_weight: '',
  stone_weight: '0',
  making_charge_type: 'Percentage',
  making_charge: '',
  wastage_type: 'Percentage',
  wastage: '',
  rate_per_gram: '',
};
const EMPTY_EXCHANGE: ExchangeItem = {
  product_name: '',
  category: '',
  metal_type: 'Gold',
  purity: '916',
  weight: '',
  wastage_weight: '',
  rate_per_unit: '',
  rate_unit: 'gram',
};
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Other'];
const inputClass =
  'mt-1 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800';

const GOLD_PURITY_LABELS: Record<string, string> = {
  '999': '24K',
  '916': '22K',
  '833': '20K',
  '750': '18K',
  '585': '14K',
};
const GOLD_PURITY_CODES: Record<string, string> = {
  '24k': '999',
  '22k': '916',
  '20k': '833',
  '18k': '750',
  '14k': '585',
};
const FALLBACK_METAL_PURITIES: Record<string, string[]> = {
  gold: ['24K', '22K', '20K', '18K', '14K'],
  silver: ['999'],
  platinum: ['950', '900'],
  diamond: ['D-F / VVS', 'G-H / VS', 'I-J / SI'],
};

const normalizePurity = (purity: string): string => {
  const normalized = purity.trim().toLowerCase().replace(/[\s/._-]/g, '');
  const karat = Object.entries(GOLD_PURITY_CODES).find(
    ([label, code]) => normalized === label || normalized === `${label}${code}`,
  );
  return karat?.[1] || normalized;
};

const getMetalPurities = (
  metal: BillingMetal | undefined,
  rates: GoldRate[],
): string[] => {
  if (!metal) return [];
  const isGold = metal.name.toLowerCase() === 'gold';
  const ratePurities = rates
    .filter(rate => rate.metal_type.toLowerCase() === metal.name.toLowerCase())
    .map(rate => {
      const purityCode = normalizePurity(rate.purity);
      return isGold ? GOLD_PURITY_LABELS[purityCode] || rate.purity.trim() : rate.purity.trim();
    });
  if (ratePurities.length) return Array.from(new Set(ratePurities));

  const configured = metal.purity
    ? (Array.isArray(metal.purity) ? metal.purity : metal.purity.split(','))
        .map(purity => purity.trim())
        .filter(Boolean)
    : [];
  const purityOptions = configured.length
    ? configured.map(purity => {
        const code = normalizePurity(purity);
        return isGold ? GOLD_PURITY_LABELS[code] || purity : purity;
      })
    : FALLBACK_METAL_PURITIES[metal.name.toLowerCase()] || [];
  return Array.from(new Set(purityOptions));
};

const getRateForExchange = (
  rates: GoldRate[],
  metalType: string,
  purity: string,
): GoldRate | undefined =>
  rates.find(
    rate =>
      rate.metal_type.toLowerCase() === metalType.toLowerCase() &&
      normalizePurity(rate.purity) === normalizePurity(purity),
  );

const getExchangeRateValue = (
  exchange: ExchangeItem,
  rates: GoldRate[],
): number => {
  if (exchange.rate_per_unit.trim()) {
    return getNumber(exchange.rate_per_unit);
  }
  const rate = getRateForExchange(rates, exchange.metal_type, exchange.purity);
  return getNumber(rate?.rate_per_unit ?? rate?.rate_per_gram);
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

const getNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const currency = (value: unknown): string =>
  `₹${getNumber(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const decodeArray = <T,>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

const getBillResponseRecord = (value: unknown): RecordValue => {
  let record =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as RecordValue)
      : {};
  for (let depth = 0; depth < 3; depth += 1) {
    const nested =
      typeof record.bill === 'object' && record.bill !== null
        ? record.bill
        : typeof record.data === 'object' && record.data !== null
          ? record.data
          : null;
    if (!nested || Array.isArray(nested)) return record;
    record = nested as RecordValue;
  }
  return record;
};

const getBillingProductNames = (value: unknown): BillingProductName[] => {
  if (
    !Array.isArray(value) ||
    !value.every(
      item =>
        typeof item === 'object' &&
        item !== null &&
        'id' in item &&
        (typeof item.id === 'string' || typeof item.id === 'number') &&
        'name_en' in item &&
        typeof item.name_en === 'string' &&
        'name_ta' in item &&
        typeof item.name_ta === 'string' &&
        (!('status' in item) || item.status === 'Active' || item.status === 'Inactive'),
    )
  ) {
    throw new Error('The server returned an invalid product name list.');
  }
  return value
    .filter(item => item.status !== 'Inactive')
    .map(item => ({
      id: item.id,
      name_en: item.name_en,
      name_ta: item.name_ta,
      status: 'Active',
    }));
};

const getProductPrice = (product: Product): number =>
  getNumber(product.final_selling_price || product.offer_price || product.mrp);

const formatDate = (value?: string): string => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const localDateTime = (): string => {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric' | 'decimal-pad';
  multiline?: boolean;
}) {
  return (
    <View className="flex-1">
      <Text className="text-xs font-bold text-slate-600">{label}</Text>
      <TextInput
        className={`${inputClass} ${multiline ? 'min-h-20' : ''}`}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        keyboardType={keyboardType}
        multiline={multiline}
        accessibilityLabel={label}
        textAlignVertical={multiline ? 'top' : 'center'}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
      />
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      className={`items-center justify-center rounded-xl px-4 py-3 ${
        secondary ? 'border border-slate-200 bg-white' : 'bg-primary'
      } ${disabled ? 'opacity-50' : ''}`}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text className={`text-sm font-bold ${secondary ? 'text-slate-700' : 'text-white'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function Billing({
  onFormVisibilityChange,
  initialBillId,
}: {
  onFormVisibilityChange?: (isOpen: boolean) => void;
  initialBillId?: string | number | null;
}) {
  const [bills, setBills] = useState<Bill[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [billingProductNames, setBillingProductNames] = useState<BillingProductName[]>([]);
  const [productNamesError, setProductNamesError] = useState('');
  const [isLoadingProductNames, setIsLoadingProductNames] = useState(true);
  const [exchangeCategories, setExchangeCategories] = useState<ProductCategory[]>([]);
  const [exchangeCategoryError, setExchangeCategoryError] = useState('');
  const [exchangeMetals, setExchangeMetals] = useState<BillingMetal[]>([]);
  const [exchangeMetalError, setExchangeMetalError] = useState('');
  const [rates, setRates] = useState<GoldRate[]>([]);
  const [accounts, setAccounts] = useState<FundAccount[]>([]);
  const [loadError, setLoadError] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [ratesError, setRatesError] = useState('');
  const [accountError, setAccountError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [printingBillId, setPrintingBillId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'FULL_PAYMENT' | 'EXCHANGE_GOLD'>('ALL');
  const [showPaymentFilter, setShowPaymentFilter] = useState(false);
  const [showForm, setShowForm] = useState(true);
  const [billStep, setBillStep] = useState<1 | 2 | 3>(1);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [customer, setCustomer] = useState<Customer>(EMPTY_CUSTOMER);
  const [savedCustomers, setSavedCustomers] = useState<SavedCustomer[]>([]);
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(true);
  const [customersError, setCustomersError] = useState('');
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [products, setProducts] = useState<BillProduct[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [metalTypeFilter, setMetalTypeFilter] = useState('All metals');
  const [productEntryMode, setProductEntryMode] = useState<'catalog' | 'manual'>('catalog');
  const [manualProduct, setManualProduct] = useState<ManualProductForm>(EMPTY_MANUAL_PRODUCT);
  const [manualPicker, setManualPicker] = useState<
    'product_name' | 'category' | 'metal_type' | 'purity' | null
  >(null);
  const [showProductPicker, setShowProductPicker] = useState(true);
  const [showProductPreview, setShowProductPreview] = useState(false);
  const [exchangePicker, setExchangePicker] = useState<{
    index: number;
    field: 'category' | 'metal_type' | 'purity';
  } | null>(null);
  const [paymentType, setPaymentType] = useState<'FULL_PAYMENT' | 'EXCHANGE_GOLD'>('FULL_PAYMENT');
  const [exchanges, setExchanges] = useState<ExchangeItem[]>([]);
  const [gstRate, setGstRate] = useState('0');
  const [discount, setDiscount] = useState('');
  const [payment, setPayment] = useState<PaymentForm | null>(null);
  const [isPaymentSaving, setIsPaymentSaving] = useState(false);
  const [paymentMethodIndex, setPaymentMethodIndex] = useState(0);

  useEffect(() => {
    onFormVisibilityChange?.(showForm);
  }, [onFormVisibilityChange, showForm]);

  const loadBills = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/billings');
      if (!Array.isArray(data)) throw new Error('The server returned an invalid bills list.');
      setBills(data as Bill[]);
    } catch (error) {
      console.error('Failed to load bills:', error);
      setLoadError(getErrorMessage(error, 'Could not load bills.'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    setIsLoadingCustomers(true);
    setCustomersError('');
    try {
      const { data } = await api.get<unknown>('/customers');
      if (!Array.isArray(data)) throw new Error('The server returned an invalid customer list.');
      const validCustomers = data.filter((value): value is SavedCustomer => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
        const id = (value as RecordValue).id;
        return typeof id === 'number' || (typeof id === 'string' && id.trim().length > 0);
      });
      setSavedCustomers(validCustomers);
    } catch (error) {
      console.error('Failed to load saved customers for billing:', error);
      setSavedCustomers([]);
      setCustomersError(getErrorMessage(error, 'Could not load saved customers.'));
    } finally {
      setIsLoadingCustomers(false);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setIsCatalogLoading(true);
    setCatalogError('');
    try {
      const firstResponse = await api.get('/products', {
        params: { page: 1, limit: PAGE_SIZE, status: 'All' },
      });
      const firstData = firstResponse.data as Product[] | {
        products?: Product[];
        pagination?: { totalPages?: number; total?: number };
      };
      const firstProducts = Array.isArray(firstData) ? firstData : firstData.products ?? [];
      const allProducts = [...firstProducts];
      const ids = new Set(allProducts.map(product => String(product.id)));
      const declaredPages = Array.isArray(firstData)
        ? 0
        : Math.max(
            getNumber(firstData.pagination?.totalPages),
            Math.ceil(getNumber(firstData.pagination?.total) / PAGE_SIZE),
          );
      for (let page = 2; page <= declaredPages; page += 1) {
        const { data } = await api.get('/products', {
          params: { page, limit: PAGE_SIZE, status: 'All' },
        });
        const pageProducts: Product[] = Array.isArray(data) ? data : data?.products ?? [];
        for (const product of pageProducts) {
          if (!ids.has(String(product.id))) {
            ids.add(String(product.id));
            allProducts.push(product);
          }
        }
        if (pageProducts.length === 0) break;
      }
      if (!declaredPages && firstProducts.length === PAGE_SIZE) {
        for (let page = 2; page <= 100; page += 1) {
          const { data } = await api.get('/products', {
            params: { page, limit: PAGE_SIZE, status: 'All' },
          });
          const pageProducts: Product[] = Array.isArray(data) ? data : data?.products ?? [];
          for (const product of pageProducts) {
            if (!ids.has(String(product.id))) {
              ids.add(String(product.id));
              allProducts.push(product);
            }
          }
          if (pageProducts.length < PAGE_SIZE) break;
        }
      }
      setCatalog(allProducts);
    } catch (error) {
      console.error('Failed to load billing product catalog:', error);
      setCatalogError(getErrorMessage(error, 'Could not load products.'));
    } finally {
      setIsCatalogLoading(false);
    }
  }, []);

  const loadBillingProductNames = useCallback(async () => {
    setProductNamesError('');
    setIsLoadingProductNames(true);
    try {
      const { data } = await api.get<unknown>('/product-names', {
        params: { activeOnly: true },
      });
      setBillingProductNames(getBillingProductNames(data));
    } catch (error) {
      console.error('Failed to load product names for billing:', error);
      setProductNamesError(getErrorMessage(error, 'Could not load saved product names.'));
    } finally {
      setIsLoadingProductNames(false);
    }
  }, []);

  const loadExchangeCategories = useCallback(async () => {
    setExchangeCategoryError('');
    try {
      const { data } = await api.get('/categories');
      if (!Array.isArray(data)) {
        throw new Error('The server returned an invalid category list.');
      }
      setExchangeCategories(
        data.filter(
          (category: ProductCategory) =>
            typeof category.name === 'string' &&
            category.name.trim() &&
            (!category.status || category.status === 'Active'),
        ),
      );
    } catch (error) {
      console.error('Failed to load exchange categories:', error);
      setExchangeCategoryError(getErrorMessage(error, 'Could not load categories.'));
    }
  }, []);

  const loadExchangeMetals = useCallback(async () => {
    setExchangeMetalError('');
    try {
      const { data } = await api.get('/metals');
      if (!Array.isArray(data)) {
        throw new Error('The server returned an invalid metal list.');
      }
      setExchangeMetals(
        data.filter(
          (metal: BillingMetal) =>
            typeof metal.name === 'string' &&
            metal.name.trim() &&
            (!metal.status || metal.status === 'Active'),
        ),
      );
    } catch (error) {
      console.error('Failed to load exchange metals:', error);
      setExchangeMetalError(getErrorMessage(error, 'Could not load metal types.'));
    }
  }, []);

  const loadSupportingData = useCallback(async () => {
    try {
      const { data } = await api.get('/gold-rates/current');
      if (!Array.isArray(data?.rates)) throw new Error('The current rate list is invalid.');
      setRates(data.rates);
      setRatesError('');
    } catch (error) {
      console.error('Failed to load gold rates for billing:', error);
      setRatesError(getErrorMessage(error, 'Could not load current rates.'));
    }

    try {
      const { data } = await api.get('/funds/accounts');
      if (!Array.isArray(data)) throw new Error('The server returned an invalid account list.');
      setAccounts(data.filter((account: FundAccount) => account.is_active));
      setAccountError('');
    } catch (error) {
      console.error('Failed to load fund accounts for billing:', error);
      setAccounts([]);
      setAccountError(getErrorMessage(error, 'Could not load fund accounts.'));
    }
  }, []);

  useEffect(() => {
    loadBills();
    loadCatalog();
    loadBillingProductNames();
    loadExchangeCategories();
    loadExchangeMetals();
    loadSupportingData();
  }, [
    loadBills,
    loadBillingProductNames,
    loadCatalog,
    loadExchangeCategories,
    loadExchangeMetals,
    loadSupportingData,
  ]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const printBill = useCallback(async (bill: Bill) => {
    const printWithSettings = async (
      settings: typeof DEFAULT_RECEIPT_SETTINGS,
    ) => {
      setPrintingBillId(String(bill.id));
      try {
        await printHtmlDocument(
          createBillPrintHtml(
            bill,
            settings,
            API_BASE_URL,
            Image.resolveAssetSource(require('../../Images/logo.png'))?.uri,
          ),
          String(bill.invoice_no || `Bill-${bill.id}`),
        );
      } catch (error) {
        console.error('Failed to print bill:', error);
        Alert.alert(
          'Could not print bill',
          getErrorMessage(error, 'Please try again.'),
        );
      } finally {
        setPrintingBillId(null);
      }
    };

    try {
      const { data } = await api.get('/receipt-settings');
      await printWithSettings(normalizeReceiptSettings(data));
    } catch (error) {
      console.error('Failed to load receipt settings for printing:', error);
      Alert.alert(
        'Receipt settings unavailable',
        'Print this bill with the default receipt details?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Print with defaults',
            onPress: () => {
              printWithSettings(DEFAULT_RECEIPT_SETTINGS).catch(printError => {
                console.error('Failed to print bill with default receipt details:', printError);
              });
            },
          },
        ],
      );
    }
  }, []);

  const filteredCustomers = useMemo(() => {
    const query = customerSearch.trim().toLowerCase();
    return savedCustomers.filter(savedCustomer =>
      [
        savedCustomer.full_name,
        savedCustomer.name,
        savedCustomer.mobile,
        savedCustomer.phone,
        savedCustomer.email,
      ].some(value => String(value || '').toLowerCase().includes(query)),
    );
  }, [customerSearch, savedCustomers]);
  const selectedSavedCustomer = savedCustomers.find(
    savedCustomer => String(savedCustomer.id) === String(customer.customer_id),
  );
  const paymentFilterLabel = paymentFilter === 'FULL_PAYMENT'
    ? 'Full payment'
    : paymentFilter === 'EXCHANGE_GOLD'
      ? 'Exchange gold'
      : 'All payments';

  const filteredBills = useMemo(() => {
    const query = search.trim().toLowerCase();
    return bills.filter(bill => {
      if (paymentFilter !== 'ALL' && bill.payment_type !== paymentFilter) return false;
      if (!query) return true;
      const customers = decodeArray<RecordValue>(bill.customers);
      const billProducts = decodeArray<RecordValue>(bill.products);
      return [
        bill.invoice_no,
        ...customers.flatMap(item => [item.name, item.phone, item.email]),
        ...billProducts.flatMap(item => [item.product_name, item.category]),
      ].some(value => String(value ?? '').toLowerCase().includes(query));
    });
  }, [bills, paymentFilter, search]);

  const exportBills = async () => {
    if (!filteredBills.length || isExporting || isImporting) return;
    setIsExporting(true);
    let exportPath: string | null = null;
    try {
      const billRows: unknown[][] = [[
        'Bill ID', 'Invoice No', 'Created At', 'Payment Type', 'Payment Method', 'Subtotal', 'Discount Amount',
        'GST Amount', 'Total Amount', 'Paid Amount', 'Balance Due', 'Customers JSON',
        'Products JSON', 'Exchanges JSON',
      ]];
      const customerRows: unknown[][] = [['Invoice No', 'Name', 'Phone', 'Email', 'Address']];
      const productRows: unknown[][] = [[
        'Invoice No', 'Product ID', 'Product Name', 'SKU', 'Category', 'Purity', 'Gross Weight',
        'Net Gold Weight', 'Making Charge Type', 'Making Charge', 'Rate per Gram', 'Gold Value',
        'MRP', 'Offer Type', 'Offer Price', 'Discount Amount', 'Tax Amount', 'Final Price',
      ]];
      const exchangeRows: unknown[][] = [[
        'Invoice No', 'Product Name', 'Category', 'Metal Type', 'Purity', 'Weight',
        'Wastage Weight', 'Net Weight', 'Rate', 'Rate Unit', 'Credit Amount',
      ]];

      filteredBills.forEach(bill => {
        const billCustomers = decodeArray<RecordValue>(bill.customers);
        const billProducts = decodeArray<RecordValue>(bill.products);
        const billExchanges = decodeArray<RecordValue>(bill.exchanges);
        billRows.push([
          bill.id,
          bill.invoice_no ?? '',
          bill.created_at ? String(bill.created_at) : '',
          bill.payment_type ?? '',
          bill.payment_method || 'Not specified',
          getNumber(bill.sub_total),
          getNumber(bill.discount_amount),
          getNumber(bill.gst_amount),
          getNumber(bill.total_amount),
          getNumber(bill.paid_amount),
          getNumber(bill.balance_due),
          JSON.stringify(billCustomers),
          JSON.stringify(billProducts),
          JSON.stringify(billExchanges),
        ]);
        billCustomers.forEach(customerRow => {
          customerRows.push([
            bill.invoice_no ?? '',
            customerRow.name ?? '',
            customerRow.phone ?? '',
            customerRow.email ?? '',
            customerRow.address ?? '',
          ]);
        });
        billProducts.forEach(product => {
          productRows.push([
            bill.invoice_no ?? '',
            product.product_id ?? '',
            product.product_name ?? '',
            product.sku ?? product.product_code ?? '',
            product.category ?? '',
            product.purity ?? '',
            product.gross_weight ?? '',
            product.net_gold_weight ?? '',
            product.making_charge_type ?? '',
            product.making_charge ?? '',
            product.rate_per_gram ?? '',
            product.gold_value ?? '',
            product.mrp ?? '',
            product.offer_type ?? '',
            product.offer_price ?? '',
            product.discount_amount ?? '',
            product.tax_amount ?? '',
            product.price ?? '',
          ]);
        });
        billExchanges.forEach(exchange => {
          exchangeRows.push([
            bill.invoice_no ?? '',
            exchange.product_name ?? '',
            exchange.category ?? '',
            exchange.metal_type ?? '',
            exchange.purity ?? '',
            exchange.weight ?? '',
            exchange.wastage_weight ?? '',
            exchange.net_weight ?? '',
            exchange.rate_per_unit ?? '',
            exchange.rate_unit ?? '',
            exchange.credit_amount ?? '',
          ]);
        });
      });

      const workbook = createXlsxBytes([
        { name: 'Bills', rows: billRows },
        { name: 'Customers', rows: customerRows },
        { name: 'Products', rows: productRows },
        { name: 'Exchanges', rows: exchangeRows },
        { name: 'Bill Import Template', rows: getBillImportRowsFromExport(billRows) },
      ]);
      const today = new Date().toLocaleDateString('en-CA');
      const filename = `billing-export-${today}.xlsx`;
      exportPath = `${RNFS.CachesDirectoryPath}/${filename}`;
      await RNFS.writeFile(exportPath, bytesToBase64(workbook), 'base64');
      const [savedFile] = await saveDocuments({
        sourceUris: [encodeURI(`file://${exportPath}`)],
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: filename,
        copy: true,
      });
      if (savedFile.error) throw new Error(savedFile.error);
      Alert.alert('Export complete', `${savedFile.name || filename} was saved to your device.`);
    } catch (error) {
      if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return;
      console.error('Failed to export billing Excel:', error);
      Alert.alert('Export failed', getErrorMessage(error, 'Could not export bills to Excel.'));
    } finally {
      if (exportPath) {
        try {
          if (await RNFS.exists(exportPath)) await RNFS.unlink(exportPath);
        } catch (cleanupError) {
          console.warn('Could not remove temporary billing export:', cleanupError);
        }
      }
      setIsExporting(false);
    }
  };

  const importBillsFromExcel = async () => {
    if (isImporting || isCatalogLoading) return;
    if (catalogError) {
      Alert.alert('Product catalog unavailable', catalogError);
      return;
    }
    if (!catalog.some(product => product.status === 'Active')) {
      Alert.alert('No active products', 'Add or activate at least one product before importing bills.');
      return;
    }

    setIsImporting(true);
    let localImportPath: string | null = null;
    try {
      const [file] = await pick({
        type: [types.xlsx],
        allowMultiSelection: false,
        allowVirtualFiles: true,
      });
      if (!file) return;
      if (!file.hasRequestedType) {
        throw new Error('Choose an .xlsx billing import workbook.');
      }
      if (file.size != null && file.size > 10 * 1024 * 1024) {
        throw new Error('The Excel file must be smaller than 10 MB.');
      }
      if (file.isVirtual && !file.convertibleToMimeTypes?.some(item => item.mimeType === types.xlsx)) {
        throw new Error('This virtual document cannot be imported as an Excel workbook.');
      }

      const [copy] = await keepLocalCopy({
        files: [{
          uri: file.uri,
          fileName: file.name || `billing-import-${Date.now()}.xlsx`,
          ...(file.isVirtual ? { convertVirtualFileToType: types.xlsx } : {}),
        }],
        destination: 'cachesDirectory',
      });
      if (copy.status !== 'success') {
        throw new Error(copy.copyError || 'Could not access the selected Excel file.');
      }
      localImportPath = copy.localUri.startsWith('file://')
        ? decodeURIComponent(copy.localUri.slice('file://'.length))
        : copy.localUri;
      const fileInfo = await RNFS.stat(localImportPath);
      if (Number(fileInfo.size) > 10 * 1024 * 1024) {
        throw new Error('The Excel file must be smaller than 10 MB.');
      }
      const fileBase64 = await RNFS.readFile(localImportPath, 'base64');
      const workbookBytes = base64ToBytes(fileBase64);
      let rows = readXlsxRows(workbookBytes, 'Bill Import Template');
      if (!rows.slice(1).some(row => row.some(value => value.trim() !== ''))) {
        rows = getBillImportRowsFromExport(readXlsxRows(workbookBytes, 'Bills'));
      }
      const entries = getBillImportEntries(rows, catalog);
      const confirmed = await new Promise<boolean>(resolve => {
        Alert.alert(
          'Confirm bill import',
          `Import ${entries.length} new bill${entries.length === 1 ? '' : 's'}? Imported bills use current catalog prices, receive new invoice numbers, and start with zero paid. Existing bills will not be changed.`,
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Import bills', onPress: () => resolve(true) },
          ],
        );
      });
      if (!confirmed) return;

      const failures: string[] = [];
      let importedCount = 0;
      for (const entry of entries) {
        try {
          await api.post('/billings', entry.payload);
          importedCount += 1;
        } catch (error) {
          console.error(`Failed to import billing row ${entry.rowNumber}:`, error);
          failures.push(`Row ${entry.rowNumber}: ${getErrorMessage(error, 'Import failed.')}`);
        }
      }
      if (importedCount > 0) await loadBills();
      if (failures.length) {
        Alert.alert(
          'Bill import incomplete',
          `Imported ${importedCount} of ${entries.length} bills. ${failures.slice(0, 3).join(' ')}${failures.length > 3 ? ` ${failures.length - 3} more row(s) failed.` : ''}`,
        );
      } else {
        Alert.alert('Import complete', `Imported ${importedCount} new bill${importedCount === 1 ? '' : 's'}.`);
      }
    } catch (error) {
      if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return;
      console.error('Failed to import billing Excel:', error);
      Alert.alert('Import failed', getErrorMessage(error, 'Could not import the Excel file.'));
    } finally {
      if (localImportPath) {
        try {
          if (await RNFS.exists(localImportPath)) await RNFS.unlink(localImportPath);
        } catch (cleanupError) {
          console.warn('Could not remove temporary billing import:', cleanupError);
        }
      }
      setIsImporting(false);
    }
  };

  const totalBilled = bills.reduce((sum, bill) => sum + getNumber(bill.total_amount), 0);
  const todayKey = new Date().toLocaleDateString('en-CA');
  const todayBilled = bills.reduce((sum, bill) => {
    if (!bill.created_at || new Date(bill.created_at).toLocaleDateString('en-CA') !== todayKey) {
      return sum;
    }
    return sum + getNumber(bill.total_amount);
  }, 0);

  const subtotal = products.reduce(
    (sum, product) => sum + getNumber(product.price) * (product.quantity || 1),
    0,
  );
  const exchangeCredit = exchanges.reduce((sum, exchange) => {
    const weight = getNumber(exchange.weight);
    const wastage = getNumber(exchange.wastage_weight);
    const rate = getExchangeRateValue(exchange, rates);
    return sum + Math.max(0, weight - wastage) * rate;
  }, 0);
  const discountAmount = discount.trim() ? Number(discount) : 0;
  const gstRateNumber = gstRate.trim() ? Number(gstRate) : 0;
  const validDiscount =
    Number.isFinite(discountAmount) &&
    discountAmount >= 0 &&
    discountAmount + exchangeCredit <= subtotal;
  const validGst =
    Number.isFinite(gstRateNumber) && gstRateNumber >= 0 && gstRateNumber <= 100;
  const gst = validDiscount && validGst
    ? Math.round(Math.max(0, subtotal - discountAmount - exchangeCredit) * gstRateNumber) / 100
    : 0;
  const total = Math.round((subtotal - discountAmount - exchangeCredit + gst) * 100) / 100;
  const visibleProducts = catalog.filter(product => {
    const query = productSearch.trim().toLowerCase();
    const matchesSearch =
      !query ||
      `${product.name} ${product.category ?? ''} ${product.purity ?? ''} ${product.product_code ?? ''}`
        .toLowerCase()
        .includes(query);
    const matchesCategory =
      categoryFilter === 'All categories' ||
      String(product.category ?? '').toLowerCase() === categoryFilter.toLowerCase();
    const matchesMetalType =
      metalTypeFilter === 'All metals' ||
      String(product.metal_type ?? 'Gold').toLowerCase() === metalTypeFilter.toLowerCase();
    return (
      matchesSearch &&
      matchesCategory &&
      matchesMetalType &&
      String(product.status ?? 'Active').toLowerCase() === 'active'
    );
  });

  const categoryOptions = useMemo(
    () => [
      'All categories',
      ...Array.from(new Set(catalog.map(product => String(product.category || '').trim()).filter(Boolean))),
    ],
    [catalog],
  );
  const metalTypeOptions = useMemo(
    () => [
      'All metals',
      ...Array.from(new Set(catalog.map(product => String(product.metal_type || 'Gold').trim()).filter(Boolean))),
    ],
    [catalog],
  );
  const exchangePickerOptions = useMemo(() => {
    if (!exchangePicker) return [];
    if (exchangePicker.field === 'category') {
      return exchangeCategories.map(category => category.name);
    }
    if (exchangePicker.field === 'metal_type') {
      return exchangeMetals.map(metal => metal.name);
    }
    const exchange = exchanges[exchangePicker.index];
    const selectedMetal = exchangeMetals.find(
      metal => metal.name.toLowerCase() === exchange?.metal_type.toLowerCase(),
    );
    return getMetalPurities(selectedMetal, rates);
  }, [exchangeCategories, exchangeMetals, exchangePicker, exchanges, rates]);

  const manualPickerOptions = useMemo(() => {
    if (manualPicker === 'product_name') {
      return billingProductNames.map(item => ({
        value: String(item.id),
        label: [item.name_en, item.name_ta].filter(Boolean).join(' · '),
      }));
    }
    if (manualPicker === 'category') {
      return [
        { value: '', label: 'No category' },
        ...exchangeCategories.map(item => ({ value: item.name, label: item.name })),
      ];
    }
    if (manualPicker === 'metal_type') {
      return exchangeMetals.map(item => ({ value: item.name, label: item.name }));
    }
    if (manualPicker === 'purity') {
      const selectedMetal = exchangeMetals.find(
        metal => metal.name.toLowerCase() === manualProduct.metal_type.toLowerCase(),
      );
      return getMetalPurities(selectedMetal, rates).map(value => ({ value, label: value }));
    }
    return [];
  }, [
    billingProductNames,
    exchangeCategories,
    exchangeMetals,
    manualPicker,
    manualProduct.metal_type,
    rates,
  ]);

  const selectExchangeOption = (value: string) => {
    if (!exchangePicker) return;
    const { index, field } = exchangePicker;
    if (field === 'category') {
      updateExchange(index, 'category', value);
    } else if (field === 'metal_type') {
      const metal = exchangeMetals.find(item => item.name === value);
      const purity = getMetalPurities(metal, rates)[0] || '';
      const rate = getRateForExchange(rates, value, purity);
      setExchanges(current =>
        current.map((exchange, itemIndex) =>
          itemIndex === index
            ? {
                ...exchange,
                metal_type: value,
                purity,
                rate_per_unit: String(rate?.rate_per_unit ?? rate?.rate_per_gram ?? ''),
                rate_unit: rate?.rate_unit ?? exchange.rate_unit,
              }
            : exchange,
        ),
      );
    } else {
      const exchange = exchanges[index];
      const rate = exchange
        ? getRateForExchange(rates, exchange.metal_type, value)
        : undefined;
      setExchanges(current =>
        current.map((item, itemIndex) =>
          itemIndex === index
            ? {
                ...item,
                purity: value,
                rate_per_unit: String(rate?.rate_per_unit ?? rate?.rate_per_gram ?? ''),
                rate_unit: rate?.rate_unit ?? item.rate_unit,
              }
            : item,
        ),
      );
    }
    setExchangePicker(null);
  };

  const selectManualOption = (value: string) => {
    if (!manualPicker) return;
    if (manualPicker === 'product_name') {
      setManualProduct(current => ({ ...current, product_name_id: value }));
    } else if (manualPicker === 'category') {
      setManualProduct(current => ({ ...current, category: value }));
    } else if (manualPicker === 'metal_type') {
      const metal = exchangeMetals.find(item => item.name === value);
      const purity = getMetalPurities(metal, rates)[0] || '';
      const rate = getRateForExchange(rates, value, purity);
      setManualProduct(current => ({
        ...current,
        metal_type: value,
        purity,
        rate_per_gram: String(rate?.rate_per_gram ?? rate?.rate_per_unit ?? ''),
      }));
    } else {
      const rate = getRateForExchange(rates, manualProduct.metal_type, value);
      setManualProduct(current => ({
        ...current,
        purity: value,
        rate_per_gram: String(rate?.rate_per_gram ?? rate?.rate_per_unit ?? ''),
      }));
    }
    setManualPicker(null);
  };

  const openManualPicker = (
    field: 'product_name' | 'category' | 'metal_type' | 'purity',
  ) => {
    Keyboard.dismiss();
    setManualPicker(field);
  };

  const selectedManualName = billingProductNames.find(
    item => String(item.id) === manualProduct.product_name_id,
  );
  const manualSelectedRate = getRateForExchange(
    rates,
    manualProduct.metal_type,
    manualProduct.purity,
  );
  const manualRate = manualProduct.rate_per_gram.trim()
    ? getNumber(manualProduct.rate_per_gram)
    : getNumber(manualSelectedRate?.rate_per_gram ?? manualSelectedRate?.rate_per_unit);
  const manualNetWeight = Math.max(
    0,
    getNumber(manualProduct.gross_weight) - getNumber(manualProduct.stone_weight),
  );
  const manualMetalValue = manualNetWeight * manualRate;
  const manualMakingValue =
    manualProduct.making_charge_type === 'Percentage'
      ? manualMetalValue * getNumber(manualProduct.making_charge) / 100
      : getNumber(manualProduct.making_charge);
  const manualWastageValue =
    manualProduct.wastage_type === 'Percentage'
      ? manualNetWeight * getNumber(manualProduct.wastage) / 100 * manualRate
      : getNumber(manualProduct.wastage) * manualRate;
  const manualPrice = Math.round(
    (manualMetalValue + manualMakingValue + manualWastageValue) * 100,
  ) / 100;

  useEffect(() => {
    if (
      manualProduct.product_name_id ||
      manualProduct.gross_weight ||
      manualProduct.rate_per_gram ||
      !exchangeMetals.length
    ) {
      return;
    }
    const defaultMetal =
      exchangeMetals.find(
        metal => metal.name.toLowerCase() === manualProduct.metal_type.toLowerCase(),
      ) ??
      exchangeMetals.find(metal => metal.name.toLowerCase() === 'gold') ??
      exchangeMetals[0];
    const purities = getMetalPurities(defaultMetal, rates);
    const purity = purities.includes(manualProduct.purity)
      ? manualProduct.purity
      : purities[0] ?? '';
    const rate = getRateForExchange(rates, defaultMetal.name, purity);
    setManualProduct(current => ({
      ...current,
      metal_type: defaultMetal.name,
      purity,
      rate_per_gram: String(rate?.rate_per_gram ?? rate?.rate_per_unit ?? ''),
    }));
  }, [
    exchangeMetals,
    manualProduct.gross_weight,
    manualProduct.metal_type,
    manualProduct.purity,
    manualProduct.product_name_id,
    manualProduct.rate_per_gram,
    rates,
  ]);

  const resetForm = () => {
    setBillStep(1);
    setEditingBill(null);
    setCustomer(EMPTY_CUSTOMER);
    setCustomerSearch('');
    setShowCustomerPicker(false);
    setProducts([]);
    setExchanges([]);
    setPaymentType('FULL_PAYMENT');
    setGstRate('0');
    setDiscount('');
    setProductSearch('');
    setCategoryFilter('All categories');
    setMetalTypeFilter('All metals');
    setProductEntryMode('catalog');
    setManualProduct(EMPTY_MANUAL_PRODUCT);
    setManualPicker(null);
    setShowProductPicker(true);
  };

  const openNewBill = () => {
    resetForm();
    setShowForm(true);
    setShowProductPicker(true);
  };

  const openEditBill = (bill: Bill) => {
    if (getNumber(bill.paid_amount) > 0) {
      Alert.alert('Cannot edit bill', 'Bills with payments recorded cannot be edited.');
      return;
    }
    const billCustomers = decodeArray<Customer>(bill.customers);
    const savedProducts = decodeArray<BillProduct>(bill.products).reduce<BillProduct[]>(
      (items, product, index) => {
        const isManualEntry = product.manual_entry === true;
        const productId = isManualEntry
          ? `manual-${String(product.product_name_id ?? index)}-${index}`
          : String(product.product_id ?? '');
        const quantity = Math.max(1, Math.floor(getNumber(product.quantity) || 1));
        const existing = isManualEntry
          ? undefined
          : items.find(item => item.manual_entry !== true && String(item.product_id) === productId);
        if (existing) {
          existing.quantity = (existing.quantity || 1) + quantity;
        } else {
          items.push({ ...product, product_id: productId, quantity });
        }
        return items;
      },
      [],
    );
    const savedExchanges = decodeArray<RecordValue>(bill.exchanges);
    setEditingBill(bill);
    setCustomer(billCustomers[0] ?? EMPTY_CUSTOMER);
    setProducts(
      savedProducts.map(product => ({
        ...product,
        product_id: String(product.product_id ?? ''),
      })),
    );
    const savedPaymentType =
      bill.payment_type === 'EXCHANGE_GOLD' ? 'EXCHANGE_GOLD' : 'FULL_PAYMENT';
    setPaymentType(savedPaymentType);
    setExchanges(savedPaymentType === 'EXCHANGE_GOLD' ? (
      savedExchanges.map(item => ({
        ...EMPTY_EXCHANGE,
        ...item,
        weight: String(item.weight ?? ''),
        wastage_weight: String(item.wastage_weight ?? ''),
        rate_per_unit: String(item.rate_per_unit ?? ''),
      })) as ExchangeItem[]
    ) : []);
    const subtotalAmount = getNumber(bill.sub_total);
    const taxable = Math.max(
      0,
      subtotalAmount - getNumber(bill.discount_amount) -
        savedExchanges.reduce((sum, item) => sum + getNumber(item.credit_amount), 0),
    );
    setGstRate(
      taxable > 0 ? String(Math.round((getNumber(bill.gst_amount) / taxable) * 10000) / 100) : '0',
    );
    setDiscount(getNumber(bill.discount_amount) ? String(bill.discount_amount) : '');
    setBillStep(3);
    setShowForm(true);
  };

  useEffect(() => {
    if (initialBillId == null || bills.length === 0) return;
    const bill = bills.find(item => String(item.id) === String(initialBillId));
    if (bill) openEditBill(bill);
  }, [initialBillId, bills]);

  const addProduct = (product: Product) => {
    const price = getProductPrice(product);
    if (price <= 0) {
      Alert.alert('Price unavailable', `${product.name} has no valid selling price.`);
      return;
    }
    setProducts(current => {
      const existing = current.find(item => String(item.product_id) === String(product.id));
      if (existing) {
        return current.map(item =>
          String(item.product_id) === String(product.id)
            ? { ...item, quantity: (item.quantity || 1) + 1 }
            : item,
        );
      }
      return [...current, {
        ...product,
        product_id: String(product.id),
        product_name: product.name,
        category: product.category,
        purity: product.purity,
        metal_type: product.metal_type || 'Gold',
        weight: product.gross_weight ?? product.weight,
        wastage_weight: product.wastage_weight,
        net_weight: product.net_gold_weight ?? product.net_weight,
        making_charge: product.making_charge,
        making_charges: product.making_charges,
        making_charge_percentage: product.making_charge_percentage,
        making_percentage: product.making_percentage,
        stone_weight:
          typeof product.stone_weight === 'number' || typeof product.stone_weight === 'string'
            ? product.stone_weight
            : undefined,
        image_url: getProductImageUrl(product),
        images: product.images,
        rate_per_gram: product.gold_rate_per_gram,
        rate_unit: product.rate_unit || 'gram',
        quantity: 1,
        price,
      }];
    });
  };

  const addManualProduct = () => {
    if (!selectedManualName) {
      Alert.alert('Product name required', 'Select a saved product name before adding this item.');
      return;
    }
    const grossWeight = getNumber(manualProduct.gross_weight);
    const stoneWeight = getNumber(manualProduct.stone_weight);
    if (
      !Number.isFinite(Number(manualProduct.gross_weight)) ||
      grossWeight <= 0 ||
      !Number.isFinite(Number(manualProduct.stone_weight)) ||
      stoneWeight < 0 ||
      stoneWeight >= grossWeight
    ) {
      Alert.alert('Invalid weight', 'Gross weight must be greater than zero and stone weight must be less than gross weight.');
      return;
    }
    if (
      !manualProduct.metal_type.trim() ||
      !manualProduct.purity.trim() ||
      !Number.isFinite(manualRate) ||
      manualRate <= 0
    ) {
      Alert.alert('Rate required', 'Select a metal and purity with a valid current rate.');
      return;
    }
    const charges = [
      manualProduct.making_charge,
      manualProduct.wastage,
    ];
    if (
      charges.some(value => value.trim() && (!Number.isFinite(Number(value)) || Number(value) < 0))
    ) {
      Alert.alert('Invalid charge', 'Making charge and wastage must be valid non-negative amounts.');
      return;
    }

    const netGoldWeight = Math.round(manualNetWeight * 1000) / 1000;
    setProducts(current => [
      ...current,
      {
        product_id: `manual-${String(selectedManualName.id)}-${Date.now()}`,
        product_name_id: selectedManualName.id,
        product_name: selectedManualName.name_en,
        product_name_ta: selectedManualName.name_ta,
        manual_entry: true,
        category: manualProduct.category,
        metal_type: manualProduct.metal_type,
        purity: manualProduct.purity,
        gross_weight: grossWeight,
        stone_weight: stoneWeight,
        net_gold_weight: netGoldWeight,
        making_charge_type: manualProduct.making_charge_type,
        making_charge: getNumber(manualProduct.making_charge),
        wastage_type: manualProduct.wastage_type,
        wastage: getNumber(manualProduct.wastage),
        rate_per_gram: manualRate,
        rate_unit: 'gram',
        quantity: 1,
        price: manualPrice,
      },
    ]);
    setManualProduct({
      ...EMPTY_MANUAL_PRODUCT,
      metal_type: manualProduct.metal_type,
      purity: manualProduct.purity,
      rate_per_gram: String(manualRate),
    });
  };

  const decreaseProductQuantity = (productId: string | number) => {
    setProducts(current =>
      current.flatMap(item => {
        if (String(item.product_id) !== String(productId)) return [item];
        const quantity = item.quantity || 1;
        return quantity <= 1 ? [] : [{ ...item, quantity: quantity - 1 }];
      }),
    );
  };

  const addExchange = () => {
    const defaultMetal =
      exchangeMetals.find(metal => metal.name.toLowerCase() === 'gold') ?? exchangeMetals[0];
    const metalType = defaultMetal?.name ?? 'Gold';
    const purity =
      getMetalPurities(defaultMetal ?? { name: metalType }, rates)[0] ??
      (metalType.toLowerCase() === 'gold' ? '22K' : '');
    const defaultRate = getRateForExchange(rates, metalType, purity);
    setExchanges(current => [
      ...current,
      {
        ...EMPTY_EXCHANGE,
        metal_type: metalType,
        purity,
        rate_unit: defaultRate?.rate_unit ?? 'gram',
        rate_per_unit: String(defaultRate?.rate_per_unit ?? defaultRate?.rate_per_gram ?? ''),
      },
    ]);
  };

  const updateExchange = (index: number, field: keyof ExchangeItem, value: string) => {
    setExchanges(current =>
      current.map((exchange, itemIndex) =>
        itemIndex === index ? { ...exchange, [field]: value } : exchange,
      ),
    );
  };

  const selectPaymentType = (type: 'FULL_PAYMENT' | 'EXCHANGE_GOLD') => {
    setPaymentType(type);
    if (type === 'FULL_PAYMENT') {
      setExchanges([]);
      return;
    }
    if (!exchanges.length) addExchange();
  };

  const saveBill = async () => {
    if (!customer.name.trim() || !customer.phone.trim()) {
      Alert.alert('Customer details required', 'Enter the customer name and phone number.');
      return;
    }
    if (!products.length) {
      Alert.alert('Products required', 'Add at least one product to this bill.');
      return;
    }
    if (
      products.some(
        product =>
          product.manual_entry === true &&
          (!product.product_name_id ||
            !Number.isFinite(Number(product.product_name_id)) ||
            Number(product.product_name_id) <= 0 ||
            !product.product_name ||
            !product.metal_type ||
            !product.purity ||
            getNumber(product.gross_weight) <= 0 ||
            getNumber(product.rate_per_gram) <= 0),
      )
    ) {
      Alert.alert('Invalid manual product', 'Review the saved name, weight, purity, and rate for each manual item.');
      return;
    }
    if (paymentType === 'EXCHANGE_GOLD' && !exchanges.length) {
      Alert.alert('Exchange item required', 'Add at least one exchange item.');
      return;
    }
    if (
      paymentType === 'EXCHANGE_GOLD' &&
      exchanges.some(item =>
        !item.category.trim() ||
        !item.metal_type.trim() ||
        !item.purity.trim() ||
        !Number.isFinite(Number(item.weight)) ||
        Number(item.weight) <= 0 ||
        !Number.isFinite(Number(item.wastage_weight || 0)) ||
        Number(item.wastage_weight || 0) < 0 ||
        Number(item.wastage_weight || 0) > Number(item.weight) ||
        !Number.isFinite(getExchangeRateValue(item, rates)) ||
        getExchangeRateValue(item, rates) <= 0,
      )
    ) {
      Alert.alert('Invalid exchange details', 'Check each exchange item’s weight, wastage, and rate.');
      return;
    }
    if (!validDiscount) {
      Alert.alert('Invalid discount', 'Discount and exchange credit cannot exceed the product subtotal.');
      return;
    }
    if (!validGst) {
      Alert.alert('Invalid GST', 'Enter a GST percentage between 0 and 100.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        customers: [customer],
        products: products.flatMap<RecordValue>(product => {
          if (product.manual_entry === true) {
            const manualItem = {
              manual_entry: true,
              product_name_id: Number(product.product_name_id),
              product_name: product.product_name,
              product_name_ta: product.product_name_ta || '',
              category: product.category || '',
              metal_type: product.metal_type,
              purity: product.purity,
              gross_weight: getNumber(product.gross_weight),
              stone_weight: getNumber(product.stone_weight),
              net_gold_weight: getNumber(product.net_gold_weight),
              making_charge_type: product.making_charge_type || 'Percentage',
              making_charge: getNumber(product.making_charge),
              wastage_type: product.wastage_type || 'Percentage',
              wastage: getNumber(product.wastage),
              rate_per_gram: getNumber(product.rate_per_gram),
              rate_unit: product.rate_unit || 'gram',
            };
            return Array.from({ length: product.quantity || 1 }, () => manualItem);
          }
          return Array.from(
            { length: product.quantity || 1 },
            () => ({ product_id: Number(product.product_id) }),
          );
        }),
        exchanges:
          paymentType === 'EXCHANGE_GOLD'
            ? exchanges.map(item => ({
                product_name:
                  item.product_name.trim() ||
                  `${item.metal_type} ${item.purity} exchange item`.trim(),
                category: item.category,
                metal_type: item.metal_type,
                purity: item.purity,
                weight: Number(item.weight),
                wastage_weight: Number(item.wastage_weight || 0),
                rate_per_unit: getExchangeRateValue(item, rates),
              }))
            : [],
        payment_type: paymentType,
        gst_rate: gstRateNumber,
        discount_amount: discountAmount,
      };
      const response = editingBill
        ? await api.put(`/billings/${editingBill.id}`, payload)
        : await api.post('/billings', payload);
      const returnedBill = getBillResponseRecord(response.data);
      const returnedId = returnedBill.id;
      const returnedInvoice = returnedBill.invoice_no ?? returnedBill.invoice_number;
      const savedBill: Bill = {
        ...(editingBill ?? {}),
        ...returnedBill,
        id:
          typeof returnedId === 'string' || typeof returnedId === 'number'
            ? returnedId
          : editingBill?.id ?? String(Date.now()),
        invoice_no:
          typeof returnedInvoice === 'string'
            ? returnedInvoice
            : editingBill?.invoice_no,
        customers: returnedBill.customers ?? [customer],
        products: returnedBill.products ?? products,
        exchanges: returnedBill.exchanges ?? payload.exchanges,
        payment_type:
          typeof returnedBill.payment_type === 'string'
            ? returnedBill.payment_type
            : paymentType,
        sub_total:
          typeof returnedBill.sub_total === 'number' ||
          typeof returnedBill.sub_total === 'string'
            ? returnedBill.sub_total
            : subtotal,
        discount_amount:
          typeof returnedBill.discount_amount === 'number' ||
          typeof returnedBill.discount_amount === 'string'
            ? returnedBill.discount_amount
            : discountAmount,
        gst_amount:
          typeof returnedBill.gst_amount === 'number' ||
          typeof returnedBill.gst_amount === 'string'
            ? returnedBill.gst_amount
            : gst,
        total_amount:
          typeof returnedBill.total_amount === 'number' ||
          typeof returnedBill.total_amount === 'string'
            ? returnedBill.total_amount
            : total,
        created_at:
          (typeof returnedBill.created_at === 'string'
            ? returnedBill.created_at
            : editingBill?.created_at) ?? new Date().toISOString(),
      };
      setShowForm(false);
      resetForm();
      await loadBills();
      Alert.alert(
        editingBill ? 'Bill updated' : 'Bill saved',
        editingBill
          ? 'The bill has been updated successfully.'
          : 'The new bill has been created successfully.',
        [
          {
            text: 'Print bill',
            onPress: () => {
              printBill(savedBill).catch(printError => {
                console.error('Failed to start bill printing:', printError);
              });
            },
          },
          { text: 'Done', style: 'cancel' },
        ],
      );
    } catch (error) {
      console.error('Failed to save bill:', error);
      Alert.alert('Could not save bill', getErrorMessage(error, 'Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  const deleteBill = (bill: Bill) => {
    Alert.alert('Delete bill?', `Delete ${bill.invoice_no || 'this bill'}? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/billings/${bill.id}`);
            setBills(current => current.filter(item => item.id !== bill.id));
          } catch (error) {
            console.error('Failed to delete bill:', error);
            Alert.alert('Delete failed', getErrorMessage(error, 'Could not delete the bill.'));
          }
        },
      },
    ]);
  };

  const openPayment = (bill: Bill, paymentKind: 'PAYMENT' | 'REFUND' = 'PAYMENT') => {
    if (!accounts.length) {
      Alert.alert(
        accountError ? 'Could not load fund accounts' : 'No fund accounts',
        accountError || 'Add and activate a fund account before recording payments.',
      );
      return;
    }
    setPaymentMethodIndex(0);
    setPayment({
      bill,
      payment_kind: paymentKind,
      amount: String(
        paymentKind === 'PAYMENT'
          ? getNumber(bill.balance_due)
          : getNumber(bill.paid_amount),
      ),
      account_id: String(accounts[0].id),
      payment_method: PAYMENT_METHODS[0],
      payment_date: localDateTime(),
      reference_number: '',
    });
  };

  const savePayment = async () => {
    if (!payment || !Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0) {
      Alert.alert('Invalid amount', 'Enter a valid payment amount.');
      return;
    }
    if (!payment.account_id) {
      Alert.alert('Account required', 'Select a fund account.');
      return;
    }
    setIsPaymentSaving(true);
    try {
      const { bill, ...paymentPayload } = payment;
      const { data } = await api.post(`/billings/${bill.id}/payments`, {
        ...paymentPayload,
        amount: Number(paymentPayload.amount),
        account_id: Number(paymentPayload.account_id),
        idempotency_key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      });
      setBills(current => current.map(item => (item.id === data.id ? data : item)));
      setPayment(null);
      Alert.alert(
        payment.payment_kind === 'PAYMENT' ? 'Payment recorded' : 'Refund recorded',
        'The bill and fund ledger have been updated.',
      );
    } catch (error) {
      console.error('Failed to record bill payment:', error);
      Alert.alert('Payment failed', getErrorMessage(error, 'Could not record this payment.'));
    } finally {
      setIsPaymentSaving(false);
    }
  };

  const updateCustomer = (field: keyof Customer, value: string) => {
    setCustomer(current => ({ ...current, [field]: value, customer_id: undefined }));
  };

  const selectCustomer = (selected?: SavedCustomer) => {
    if (!selected) {
      setCustomer(current => ({ ...current, customer_id: undefined }));
    } else {
      setCustomer({
        customer_id: String(selected.id),
        name: selected.full_name || selected.name || '',
        phone: selected.mobile || selected.phone || '',
        email: selected.email || '',
        address: [
          selected.address,
          selected.city,
          selected.district,
          selected.state,
          selected.pincode,
        ].filter(Boolean).join(', '),
      });
    }
    setCustomerSearch('');
    setShowCustomerPicker(false);
  };

  if (payment) {
    return (
      <View className="flex-1 bg-background">
        <ScrollView contentContainerClassName="gap-4 px-4 pb-8 pt-4" keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => setPayment(null)}
              className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white"
              accessibilityRole="button"
              accessibilityLabel="Back to bills"
            >
              <Text className="text-xl text-slate-700">‹</Text>
            </Pressable>
            <View>
              <Text className="text-xs font-semibold text-slate-500">
                {payment.payment_kind === 'PAYMENT' ? 'Collect payment' : 'Refund payment'}
              </Text>
              <Text className="text-lg font-extrabold text-slate-900">
                {payment.bill.invoice_no || 'Bill'}
              </Text>
            </View>
          </View>
          <View className="gap-4 rounded-2xl border border-slate-100 bg-white p-4">
            <Text className="text-sm text-slate-600">
              Paid {currency(payment.bill.paid_amount)} · Due {currency(payment.bill.balance_due)}
            </Text>
            <Field
              label="Amount (₹)"
              value={payment.amount}
              onChangeText={value => setPayment(current => current && { ...current, amount: value })}
              keyboardType="decimal-pad"
            />
            <Text className="text-xs font-bold text-slate-600">Fund account</Text>
            {accounts.map(account => (
              <Pressable
                key={account.id}
                onPress={() =>
                  setPayment(current =>
                    current && { ...current, account_id: String(account.id) },
                  )
                }
                className={`rounded-xl border px-3 py-3 ${
                  payment.account_id === String(account.id)
                    ? 'border-primary bg-emerald-50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <Text className="text-sm font-semibold text-slate-800">{account.name}</Text>
              </Pressable>
            ))}
            <Text className="text-xs font-bold text-slate-600">Payment method</Text>
            <View className="flex-row flex-wrap gap-2">
              {PAYMENT_METHODS.map((method, index) => (
                <Pressable
                  key={method}
                  onPress={() => {
                    setPaymentMethodIndex(index);
                    setPayment(current => current && { ...current, payment_method: method });
                  }}
                  className={`rounded-full border px-3 py-2 ${
                    paymentMethodIndex === index
                      ? 'border-primary bg-primary'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      paymentMethodIndex === index ? 'text-white' : 'text-slate-600'
                    }`}
                  >
                    {method}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Field
              label="Date and time"
              value={payment.payment_date}
              onChangeText={value =>
                setPayment(current => current && { ...current, payment_date: value })
              }
            />
            <Field
              label="Reference number / transaction ID"
              value={payment.reference_number}
              onChangeText={value =>
                setPayment(current => current && { ...current, reference_number: value })
              }
            />
            <ActionButton
              label={isPaymentSaving ? 'Saving payment…' : 'Confirm payment'}
              onPress={savePayment}
              disabled={isPaymentSaving}
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  if (showForm) {
    return (
      <View className="flex-1 bg-background">
        <ScrollView
          className="flex-1"
          contentContainerClassName={`gap-4 px-4 pt-4 ${billStep === 1 ? 'pb-4' : 'pb-8'}`}
          keyboardShouldPersistTaps="handled"
        >
          <View className="-mx-4 -mt-4 flex-row items-center gap-3 border-b border-[#00382E] bg-primary px-4 py-3">
            <Pressable
              onPress={() => {
                if (!isSaving) {
                  setShowForm(false);
                  resetForm();
                }
              }}
              className="h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40 active:bg-emerald-900/70"
              accessibilityRole="button"
              accessibilityLabel="Back to bills"
            >
              <Text className="text-xl text-white">‹</Text>
            </Pressable>
            <View className="min-w-0 flex-1">
              <Text className="text-xl font-extrabold text-white">
                {editingBill ? 'Edit Bill' : 'New Bill'}
              </Text>
              <Text className="text-[10px] font-medium text-emerald-200">
                Sri Golds Jewellery
              </Text>
            </View>
            <View
              className="relative w-32 flex-row items-start justify-between"
              accessible
              accessibilityLabel={`Billing progress, step ${billStep} of 3`}
            >
              <View className="absolute left-[18px] right-[18px] top-[11px] h-0.5 bg-emerald-900">
                <View
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${((billStep - 1) / 2) * 100}%` }}
                />
              </View>
              {[1, 2, 3].map(step => (
                <View key={step} className="z-10 w-9 items-center">
                  <View className={`h-6 w-6 items-center justify-center rounded-full border ${
                    billStep >= step
                      ? 'border-accent bg-accent'
                      : 'border-emerald-700 bg-primary'
                  }`}>
                    <Text className={`text-[10px] font-bold ${
                      billStep >= step ? 'text-primary-dark' : 'text-emerald-200'
                    }`}>
                      {step}
                    </Text>
                  </View>
                  <Text
                    className={`mt-1 text-[8px] font-semibold ${
                      billStep === step ? 'text-white' : 'text-emerald-200'
                    }`}
                    numberOfLines={1}
                  >
                    {step === 1 ? 'Products' : step === 2 ? 'Address' : 'Summary'}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {billStep === 1 ? (
          <View className="gap-3">
            {showProductPicker ? (
              <View className="gap-3 border-t border-slate-100 pt-3">
                <Text className="text-sm font-extrabold text-slate-900">Add products</Text>
                <View className="flex-row gap-2">
                  {(['catalog', 'manual'] as const).map(mode => (
                    <Pressable
                      key={mode}
                      onPress={() => setProductEntryMode(mode)}
                      className={`flex-1 items-center rounded-xl border px-3 py-3 ${
                        productEntryMode === mode
                          ? 'border-primary bg-primary'
                          : 'border-slate-200 bg-white'
                      }`}
                      accessibilityRole="button"
                      accessibilityLabel={mode === 'catalog' ? 'Use catalog products' : 'Use manual entry'}
                      accessibilityState={{ selected: productEntryMode === mode }}
                    >
                      <Text className={`text-xs font-bold ${
                        productEntryMode === mode ? 'text-white' : 'text-slate-700'
                      }`}>
                        {mode === 'catalog' ? 'Catalog' : 'Manual entry'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {productEntryMode === 'catalog' ? (
                  <>
                    <TextInput
                      className={inputClass}
                      value={productSearch}
                      onChangeText={setProductSearch}
                      placeholder="Search name, category, purity, or SKU"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="none"
                    />
                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => Alert.alert(
                          'Category',
                          'Select a category',
                          [
                            ...categoryOptions.map(option => ({
                              text: option,
                              onPress: () => setCategoryFilter(option),
                            })),
                            { text: 'Cancel', style: 'cancel' },
                          ],
                        )}
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3"
                        accessibilityRole="button"
                      >
                        <Text className="text-[10px] font-semibold text-slate-500">Category</Text>
                        <Text className="mt-1 text-xs font-bold text-slate-800" numberOfLines={1}>
                          {categoryFilter}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => Alert.alert(
                          'Metal type',
                          'Select a metal type',
                          [
                            ...metalTypeOptions.map(option => ({
                              text: option,
                              onPress: () => setMetalTypeFilter(option),
                            })),
                            { text: 'Cancel', style: 'cancel' },
                          ],
                        )}
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3"
                        accessibilityRole="button"
                      >
                        <Text className="text-[10px] font-semibold text-slate-500">Metal type</Text>
                        <Text className="mt-1 text-xs font-bold text-slate-800" numberOfLines={1}>
                          {metalTypeFilter}
                        </Text>
                      </Pressable>
                    </View>
                    <ScrollView className="mt-3" nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {catalogError ? (
                        <View className="gap-2 rounded-xl bg-rose-50 p-3">
                          <Text className="text-xs text-rose-700">{catalogError}</Text>
                          <ActionButton label="Retry loading products" onPress={() => { loadCatalog(); }} secondary />
                        </View>
                      ) : null}
                      {isCatalogLoading && catalog.length === 0 && !catalogError ? (
                        <View className="flex-row flex-wrap">
                          {[0, 1, 2, 3].map(index => (
                            <View key={index} className="w-1/2 px-1 pb-2">
                              <View className="min-h-52 gap-2 rounded-xl border border-slate-100 bg-white p-2">
                                <AdminSkeleton className="mb-1 h-24 w-full rounded-lg" />
                                <AdminSkeleton className="h-4 w-3/4 rounded" />
                                <AdminSkeleton className="h-3 w-1/2 rounded" />
                                <AdminSkeleton className="h-4 w-2/3 rounded" />
                                <AdminSkeleton className="mt-1 h-8 w-full rounded-lg" />
                              </View>
                            </View>
                          ))}
                        </View>
                      ) : visibleProducts.length ? (
                        <View className="flex-row flex-wrap">
                          {visibleProducts.map(product => {
                            const selectedProduct = products.find(
                              item => item.manual_entry !== true && String(item.product_id) === String(product.id),
                            );
                            const quantity = selectedProduct?.quantity || 0;
                            const image = getProductImageUrl(product);
                            return (
                              <View key={product.id} className="w-1/2 px-1 pb-2">
                                <View className="min-h-52 rounded-xl border border-slate-100 bg-white p-2">
                                  {image ? (
                                    <Image
                                      source={{ uri: image }}
                                      className="mb-2 h-24 w-full rounded-lg bg-slate-100"
                                      resizeMode="cover"
                                      accessibilityLabel={`${product.name} image`}
                                    />
                                  ) : (
                                    <View className="mb-2 h-24 w-full items-center justify-center rounded-lg bg-slate-100">
                                      <Text className="text-2xl font-bold text-slate-300">◆</Text>
                                    </View>
                                  )}
                                  <Text className="text-sm font-bold text-slate-800" numberOfLines={2}>
                                    {product.name}
                                  </Text>
                                  <Text className="mt-1 text-xs text-slate-500" numberOfLines={1}>
                                    {[product.category, product.purity].filter(Boolean).join(' · ') || 'Uncategorized'}
                                  </Text>
                                  <Text className="mt-1 text-sm font-bold text-primary-dark" numberOfLines={1}>
                                    {currency(getProductPrice(product))}
                                  </Text>
                                  {quantity === 0 ? (
                                    <Pressable
                                      onPress={() => addProduct(product)}
                                      className="mt-2 items-center rounded-lg bg-primary py-2"
                                      accessibilityRole="button"
                                      accessibilityLabel={`Increase ${product.name} quantity`}
                                    >
                                      <Text className="text-lg font-bold text-white">+</Text>
                                    </Pressable>
                                  ) : (
                                    <View className="mt-2 flex-row items-center justify-between rounded-lg bg-emerald-50 px-2 py-1">
                                      <Pressable
                                        onPress={() => decreaseProductQuantity(product.id)}
                                        className="h-8 w-9 items-center justify-center rounded-md"
                                        accessibilityRole="button"
                                        accessibilityLabel={`Decrease ${product.name} quantity`}
                                      >
                                        <Text className="text-lg font-bold text-emerald-800">−</Text>
                                      </Pressable>
                                      <Text className="text-sm font-bold text-emerald-800">{quantity}</Text>
                                      <Pressable
                                        onPress={() => addProduct(product)}
                                        className="h-8 w-9 items-center justify-center rounded-md"
                                        accessibilityRole="button"
                                        accessibilityLabel={`Increase ${product.name} quantity`}
                                      >
                                        <Text className="text-lg font-bold text-emerald-800">+</Text>
                                      </Pressable>
                                    </View>
                                  )}
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      ) : (
                        <Text className="py-4 text-center text-sm text-slate-500">
                          {catalog.length
                            ? 'No active products match this search.'
                            : 'No active products are available.'}
                        </Text>
                      )}
                    </ScrollView>
                  </>
                ) : (
                  <View className="gap-3 rounded-xl border border-amber-100 bg-amber-50/50 p-3">
                    <Text className="text-xs text-slate-600">
                      Add an item using a saved English and Tamil product name.
                    </Text>
                    {isLoadingProductNames ? (
                      <View className="gap-2 py-2">
                        <AdminSkeleton className="h-3 w-1/3 rounded" />
                        <AdminSkeleton className="h-11 w-full rounded-xl" />
                      </View>
                    ) : productNamesError ? (
                      <View className="gap-2 rounded-xl bg-rose-50 p-3">
                        <Text className="text-xs text-rose-700">{productNamesError}</Text>
                        <ActionButton
                          label="Retry loading saved names"
                          onPress={() => { loadBillingProductNames(); }}
                          secondary
                        />
                      </View>
                    ) : billingProductNames.length === 0 ? (
                      <Text className="rounded-xl bg-white p-3 text-xs text-slate-600">
                        No active names found. Add names first in More → Bilingual Product Names.
                      </Text>
                    ) : (
                      <View>
                        <Text className="text-xs font-bold text-slate-600">Saved product name *</Text>
                        <Pressable
                          onPress={() => openManualPicker('product_name')}
                          className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                          accessibilityRole="button"
                          accessibilityLabel="Select saved product name"
                        >
                          <Text className={`flex-1 text-sm ${
                            selectedManualName ? 'text-slate-800' : 'text-slate-400'
                          }`}>
                            {selectedManualName
                              ? [selectedManualName.name_en, selectedManualName.name_ta].filter(Boolean).join(' · ')
                              : 'Select a saved product name'}
                          </Text>
                          <Text className="ml-2 text-slate-500">⌄</Text>
                        </Pressable>
                      </View>
                    )}
                    <View>
                      <Text className="text-xs font-bold text-slate-600">Category</Text>
                      <Pressable
                        onPress={() => openManualPicker('category')}
                        className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                        accessibilityRole="button"
                        accessibilityLabel="Select manual product category"
                      >
                        <Text className={`text-sm ${
                          manualProduct.category ? 'text-slate-800' : 'text-slate-400'
                        }`}>
                          {manualProduct.category || 'Optional category'}
                        </Text>
                        <Text className="text-slate-500">⌄</Text>
                      </Pressable>
                      {exchangeCategoryError ? (
                        <View className="mt-2 flex-row items-center justify-between gap-2">
                          <Text className="flex-1 text-xs text-rose-700">{exchangeCategoryError}</Text>
                          <Pressable onPress={() => { loadExchangeCategories(); }}>
                            <Text className="text-xs font-bold text-primary">Retry</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                    <View className="flex-row gap-3">
                      {([
                        { field: 'metal_type' as const, label: 'Metal *', value: manualProduct.metal_type },
                        { field: 'purity' as const, label: 'Purity *', value: manualProduct.purity },
                      ]).map(item => (
                        <View key={item.field} className="flex-1">
                          <Text className="text-xs font-bold text-slate-600">{item.label}</Text>
                          <Pressable
                            onPress={() => openManualPicker(item.field)}
                            className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                            accessibilityRole="button"
                            accessibilityLabel={`Select manual product ${item.field === 'metal_type' ? 'metal' : 'purity'}`}
                          >
                            <Text className="text-sm text-slate-800">{item.value || 'Select'}</Text>
                            <Text className="text-slate-500">⌄</Text>
                          </Pressable>
                        </View>
                      ))}
                    </View>
                    {exchangeMetalError ? (
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 text-xs text-rose-700">{exchangeMetalError}</Text>
                        <Pressable onPress={() => { loadExchangeMetals(); }}>
                          <Text className="text-xs font-bold text-primary">Retry</Text>
                        </Pressable>
                      </View>
                    ) : null}
                    <View className="flex-row gap-3">
                      <Field
                        label="Gross weight (g) *"
                        value={manualProduct.gross_weight}
                        onChangeText={value => setManualProduct(current => ({ ...current, gross_weight: value }))}
                        placeholder="Enter gross weight"
                        keyboardType="decimal-pad"
                      />
                      <Field
                        label="Stone weight (g)"
                        value={manualProduct.stone_weight}
                        onChangeText={value => setManualProduct(current => ({ ...current, stone_weight: value }))}
                        placeholder="0"
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <Text className="text-xs font-bold text-slate-700">
                      Net gold weight: {manualNetWeight.toFixed(3)} g
                    </Text>
                    <View className="gap-2">
                      <Text className="text-xs font-bold text-slate-600">Making charge type</Text>
                      <View className="flex-row gap-2">
                        {(['Percentage', 'Fixed Amount'] as const).map(type => (
                          <Pressable
                            key={type}
                            onPress={() => setManualProduct(current => ({ ...current, making_charge_type: type }))}
                            className={`flex-1 rounded-lg border px-2 py-2 ${
                              manualProduct.making_charge_type === type
                                ? 'border-primary bg-emerald-50'
                                : 'border-slate-200 bg-white'
                            }`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: manualProduct.making_charge_type === type }}
                          >
                            <Text className="text-center text-xs font-semibold text-slate-700">{type}</Text>
                          </Pressable>
                        ))}
                      </View>
                      <Field
                        label={manualProduct.making_charge_type === 'Percentage' ? 'Making charge (%)' : 'Making charge (₹)'}
                        value={manualProduct.making_charge}
                        onChangeText={value => setManualProduct(current => ({ ...current, making_charge: value }))}
                        placeholder="0"
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <View className="gap-2">
                      <Text className="text-xs font-bold text-slate-600">Wastage type</Text>
                      <View className="flex-row gap-2">
                        {(['Percentage', 'Grams'] as const).map(type => (
                          <Pressable
                            key={type}
                            onPress={() => setManualProduct(current => ({ ...current, wastage_type: type }))}
                            className={`flex-1 rounded-lg border px-2 py-2 ${
                              manualProduct.wastage_type === type
                                ? 'border-primary bg-emerald-50'
                                : 'border-slate-200 bg-white'
                            }`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: manualProduct.wastage_type === type }}
                          >
                            <Text className="text-center text-xs font-semibold text-slate-700">{type}</Text>
                          </Pressable>
                        ))}
                      </View>
                      <Field
                        label={manualProduct.wastage_type === 'Percentage' ? 'Wastage (%)' : 'Wastage (g)'}
                        value={manualProduct.wastage}
                        onChangeText={value => setManualProduct(current => ({ ...current, wastage: value }))}
                        placeholder="0"
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <Field
                      label="Rate per gram (₹) *"
                      value={manualProduct.rate_per_gram || String(manualSelectedRate?.rate_per_gram ?? manualSelectedRate?.rate_per_unit ?? '')}
                      onChangeText={value => setManualProduct(current => ({ ...current, rate_per_gram: value }))}
                      placeholder="Enter rate per gram"
                      keyboardType="decimal-pad"
                    />
                    {ratesError ? (
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 text-xs text-rose-700">{ratesError}</Text>
                        <Pressable onPress={() => { loadSupportingData(); }}>
                          <Text className="text-xs font-bold text-primary">Retry</Text>
                        </Pressable>
                      </View>
                    ) : null}
                    <View className="gap-1 rounded-xl bg-white p-3">
                      <Text className="text-xs font-semibold text-slate-600">
                        Gold {currency(manualMetalValue)} · Making {currency(manualMakingValue)} · Wastage {currency(manualWastageValue)}
                      </Text>
                      <Text className="text-sm font-extrabold text-primary-dark">
                        Manual item total: {currency(manualPrice)}
                      </Text>
                    </View>
                    <ActionButton label="Add manual product" onPress={addManualProduct} />
                  </View>
                )}
              </View>
            ) : null}

          </View>
          ) : null}

          {billStep === 2 ? (
            <View className="gap-4 rounded-2xl border border-slate-100 bg-white p-4">
              <View className="gap-1">
                <Text className="text-base font-extrabold text-slate-900">Customer address</Text>
                <Text className="text-xs text-slate-500">
                  Enter the customer details for this bill. Name and phone are required.
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setCustomerSearch('');
                  setShowCustomerPicker(true);
                }}
                className="flex-row items-center rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3"
                accessibilityRole="button"
                accessibilityLabel="Choose saved customer"
              >
                <Ionicons name="person-circle-outline" size={20} color="#047857" />
                <Text className="ml-2 flex-1 text-xs font-bold text-emerald-800">
                  {isLoadingCustomers
                    ? 'Loading saved customers…'
                    : customer.customer_id
                      ? `Change saved customer · ${selectedSavedCustomer?.full_name || selectedSavedCustomer?.name || customer.name}`
                      : 'Choose saved customer (optional)'}
                </Text>
                <Text className="text-base font-bold text-emerald-700">⌄</Text>
              </Pressable>
              <Field label="Customer name *" value={customer.name} onChangeText={value => updateCustomer('name', value)} placeholder="Enter customer name" />
              <Field label="Phone number *" value={customer.phone} onChangeText={value => updateCustomer('phone', value)} keyboardType="phone-pad" placeholder="Enter phone number" />
              <Field label="Email" value={customer.email} onChangeText={value => updateCustomer('email', value)} keyboardType="email-address" placeholder="Enter email" />
              <Field label="Address" value={customer.address} onChangeText={value => updateCustomer('address', value)} placeholder="Enter address" multiline />
              <View className="flex-row gap-3 pt-1">
                <View className="flex-1">
                  <ActionButton
                    label="Back"
                    onPress={() => {
                      setShowProductPicker(true);
                      setBillStep(1);
                    }}
                    secondary
                  />
                </View>
                <View className="flex-1">
                  <ActionButton
                    label="Continue"
                    onPress={() => {
                      if (!customer.name.trim() || !customer.phone.trim()) {
                        Alert.alert('Customer details required', 'Enter the customer name and phone number.');
                        return;
                      }
                      setBillStep(3);
                    }}
                    secondary={!customer.name.trim() || !customer.phone.trim()}
                  />
                </View>
              </View>
            </View>
          ) : null}

          {billStep === 3 ? (
          <>
          <View className="gap-3 rounded-2xl border border-slate-100 bg-white p-4">
            <Text className="text-base font-extrabold text-slate-900">Payment method</Text>
            <View className="flex-row gap-2">
              {(['FULL_PAYMENT', 'EXCHANGE_GOLD'] as const).map(type => (
                <Pressable
                  key={type}
                  onPress={() => selectPaymentType(type)}
                  className={`flex-1 items-center rounded-xl border px-3 py-3 ${
                    paymentType === type ? 'border-primary bg-primary' : 'border-slate-200 bg-white'
                  }`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: paymentType === type }}
                >
                  <Text className={`text-xs font-bold ${paymentType === type ? 'text-white' : 'text-slate-700'}`}>
                    {type === 'FULL_PAYMENT' ? 'Full payment' : 'Exchange gold'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {paymentType === 'EXCHANGE_GOLD' ? (
              <View className="gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm font-bold text-amber-900">Exchange items</Text>
                  <Pressable onPress={addExchange} className="rounded-lg bg-amber-100 px-3 py-2">
                    <Text className="text-xs font-bold text-amber-900">+ Add item</Text>
                  </Pressable>
                </View>
                {ratesError ? <Text className="text-xs text-rose-700">{ratesError}</Text> : null}
                {exchanges.map((exchange, index) => {
                  const selectedRate = rates.find(
                    rate =>
                      rate.metal_type.toLowerCase() === exchange.metal_type.toLowerCase() &&
                      normalizePurity(rate.purity) === normalizePurity(exchange.purity),
                  );
                  const netWeight = Math.max(
                    0,
                    getNumber(exchange.weight) - getNumber(exchange.wastage_weight),
                  );
                  return (
                    <View key={`exchange-${index}`} className="gap-3 rounded-xl bg-white p-3">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-slate-700">Exchange item {index + 1}</Text>
                        <Pressable onPress={() => setExchanges(current => current.filter((_, i) => i !== index))}>
                          <Text className="font-bold text-rose-600">Remove</Text>
                        </Pressable>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs font-bold text-slate-600">Category *</Text>
                        <Pressable
                          onPress={() => setExchangePicker({ index, field: 'category' })}
                          className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                          accessibilityRole="button"
                          accessibilityLabel={`Select category for exchange item ${index + 1}`}
                        >
                          <Text className={`text-sm ${exchange.category ? 'text-slate-800' : 'text-slate-400'}`}>
                            {exchange.category || 'Select category'}
                          </Text>
                          <Text className="text-slate-500">⌄</Text>
                        </Pressable>
                        {exchangeCategoryError ? (
                          <View className="mt-2 flex-row items-center justify-between gap-2">
                            <Text className="flex-1 text-xs text-rose-700">
                              {exchangeCategoryError}
                            </Text>
                            <Pressable
                              onPress={() => { loadExchangeCategories(); }}
                              accessibilityRole="button"
                            >
                              <Text className="text-xs font-bold text-primary">Retry</Text>
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                      <View className="flex-row gap-3">
                        <View className="flex-1">
                          <Text className="text-xs font-bold text-slate-600">Metal type *</Text>
                          <Pressable
                            onPress={() => setExchangePicker({ index, field: 'metal_type' })}
                            className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                            accessibilityRole="button"
                            accessibilityLabel={`Select metal type for exchange item ${index + 1}`}
                          >
                            <Text className={`text-sm ${exchange.metal_type ? 'text-slate-800' : 'text-slate-400'}`}>
                              {exchange.metal_type || 'Select metal'}
                            </Text>
                            <Text className="text-slate-500">⌄</Text>
                          </Pressable>
                        </View>
                        <View className="flex-1">
                          <Text className="text-xs font-bold text-slate-600">Purity *</Text>
                          <Pressable
                            onPress={() => setExchangePicker({ index, field: 'purity' })}
                            className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                            accessibilityRole="button"
                            accessibilityLabel={`Select purity for exchange item ${index + 1}`}
                          >
                            <Text className={`text-sm ${exchange.purity ? 'text-slate-800' : 'text-slate-400'}`}>
                              {exchange.purity || 'Select purity'}
                            </Text>
                            <Text className="text-slate-500">⌄</Text>
                          </Pressable>
                        </View>
                      </View>
                      {exchangeMetalError ? (
                        <View className="flex-row items-center justify-between gap-2">
                          <Text className="flex-1 text-xs text-rose-700">{exchangeMetalError}</Text>
                          <Pressable onPress={() => { loadExchangeMetals(); }} accessibilityRole="button">
                            <Text className="text-xs font-bold text-primary">Retry</Text>
                          </Pressable>
                        </View>
                      ) : null}
                      <View className="flex-row gap-3">
                        <Field label="Weight (g)" value={exchange.weight} onChangeText={value => updateExchange(index, 'weight', value)} keyboardType="decimal-pad" />
                        <Field label="Wastage (g)" value={exchange.wastage_weight} onChangeText={value => updateExchange(index, 'wastage_weight', value)} keyboardType="decimal-pad" />
                      </View>
                      <Field
                        label={`Rate (₹ / ${exchange.rate_unit || 'gram'})`}
                        value={exchange.rate_per_unit || String(selectedRate?.rate_per_unit ?? selectedRate?.rate_per_gram ?? '')}
                        onChangeText={value => updateExchange(index, 'rate_per_unit', value)}
                        keyboardType="decimal-pad"
                      />
                      <Text className="text-xs font-bold text-amber-800">
                        Net weight {netWeight.toFixed(3)} {exchange.rate_unit || 'g'} · Credit {currency(netWeight * getExchangeRateValue(exchange, rates))}
                      </Text>
                    </View>
                  );
                })}
                {!exchanges.length ? (
                  <Text className="text-xs text-amber-800">Add an exchange item to continue.</Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="gap-3 rounded-2xl border border-slate-100 bg-white p-4">
            <Text className="text-base font-extrabold text-slate-900">Bill summary</Text>
            <SummaryRow label="Products subtotal" value={currency(subtotal)} />
            <Field label="Discount (₹)" value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" placeholder="0.00" />
            {paymentType === 'EXCHANGE_GOLD' ? (
              <SummaryRow label="Exchange credit" value={`−${currency(exchangeCredit)}`} />
            ) : null}
            <Field label="GST rate (%)" value={gstRate} onChangeText={setGstRate} keyboardType="decimal-pad" placeholder="0" />
            <SummaryRow label={`GST (${gstRate || '0'}%)`} value={validGst ? currency(gst) : '—'} />
            {!validDiscount || !validGst ? (
              <Text className="text-xs font-semibold text-rose-600">
                Check discount, exchange credit, and GST values.
              </Text>
            ) : null}
            <View className="border-t border-slate-100 pt-3">
              <SummaryRow label="Total bill" value={validDiscount && validGst ? currency(total) : '—'} bold />
            </View>
            <View className="flex-row gap-3 pt-1">
              <View className="flex-1">
                <ActionButton
                  label="Back"
                  onPress={() => setBillStep(2)}
                  secondary
                />
              </View>
              <View className="flex-1">
                <ActionButton
                  label={isSaving ? 'Saving…' : editingBill ? 'Update bill' : 'Save bill'}
                  onPress={saveBill}
                  disabled={isSaving || !validDiscount || !validGst}
                />
              </View>
            </View>
          </View>
          </>
          ) : null}
        </ScrollView>

        {showProductPreview ? (
          <View className="absolute inset-0 z-50 flex-1 justify-end bg-black/50">
            <Pressable
              className="absolute inset-0"
              onPress={() => setShowProductPreview(false)}
              accessibilityRole="button"
              accessibilityLabel="Close product preview"
            />
            <SafeAreaView
              edges={['bottom', 'left', 'right']}
              className="h-[85%] max-h-[90%] rounded-t-3xl bg-white px-4 pt-3"
            >
              <View className="mx-auto mb-3 h-1 w-12 rounded-full bg-slate-300" />
              <View className="mb-3 flex-row items-center justify-between">
                <View>
                  <Text className="text-base font-extrabold text-slate-900">Products preview</Text>
                  <Text className="mt-1 text-xs text-slate-500">
                    {products.length} item{products.length === 1 ? '' : 's'} selected
                  </Text>
                </View>
                <Pressable
                  onPress={() => setShowProductPreview(false)}
                  className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                  accessibilityRole="button"
                  accessibilityLabel="Close product preview"
                >
                  <Text className="text-lg font-bold text-slate-600">×</Text>
                </Pressable>
              </View>
              <ScrollView className="flex-1" nestedScrollEnabled>
                {products.length ? products.map((product, index) => {
                  const image = getProductImageUrl(product);
                  return (
                    <View key={`${product.product_id}-${index}`} className="mb-2 flex-row items-center rounded-xl border border-slate-100 p-3">
                      {image ? (
                        <Image
                          source={{ uri: image }}
                          className="mr-3 h-20 w-20 rounded-lg bg-slate-100"
                          resizeMode="cover"
                          accessibilityLabel={`${product.product_name || 'Product'} image`}
                        />
                      ) : (
                        <View className="mr-3 h-20 w-20 items-center justify-center rounded-lg bg-slate-100">
                          <Text className="text-2xl font-bold text-slate-300">◆</Text>
                        </View>
                      )}
                      <View className="flex-1">
                        <Text className="text-sm font-bold text-slate-800">
                          {product.product_name || 'Product'}
                        </Text>
                        {product.product_name_ta ? (
                          <Text className="mt-1 text-xs text-slate-600">
                            {product.product_name_ta}
                          </Text>
                        ) : null}
                        <Text className="mt-1 text-xs text-slate-500">
                          {[product.category, product.purity].filter(Boolean).join(' · ') || '—'}
                        </Text>
                        <Text className="mt-2 text-sm font-extrabold text-primary-dark">
                          {currency(getNumber(product.price) * (product.quantity || 1))}
                        </Text>
                        {(product.quantity || 1) > 1 ? (
                          <Text className="mt-1 text-xs text-slate-500">
                            Qty: {product.quantity}
                          </Text>
                        ) : null}
                        {product.manual_entry === true ? (
                          <Pressable
                            onPress={() =>
                              setProducts(current => current.filter((_, itemIndex) => itemIndex !== index))
                            }
                            className="mt-2 self-start rounded-lg bg-rose-50 px-3 py-2"
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${product.product_name || 'manual product'} from bill`}
                          >
                            <Text className="text-xs font-bold text-rose-700">Remove manual item</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                }) : (
                  <Text className="py-8 text-center text-sm text-slate-500">
                    Add a product to preview your bill.
                  </Text>
                )}
              </ScrollView>
              <Pressable
                onPress={() => {
                  if (!products.length) {
                    Alert.alert('Products required', 'Add at least one product to continue.');
                    return;
                  }
                  setShowProductPreview(false);
                  setShowProductPicker(false);
                  setBillStep(2);
                }}
                className="mt-3 items-center rounded-xl bg-primary py-3.5"
                accessibilityRole="button"
                accessibilityLabel="Continue to customer details"
              >
                <Text className="text-sm font-bold text-white">Next</Text>
              </Pressable>
            </SafeAreaView>
          </View>
        ) : null}

        {manualPicker ? (
          <View className="absolute inset-0 z-50 justify-center bg-black/50 px-6">
            <Pressable
              className="absolute inset-0"
              onPress={() => setManualPicker(null)}
              accessibilityRole="button"
              accessibilityLabel="Close manual product picker"
            />
            <View className="max-h-[75%] rounded-2xl bg-white p-4">
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-base font-extrabold text-slate-900">
                  {manualPicker === 'product_name'
                    ? 'Select saved product name'
                    : manualPicker === 'category'
                      ? 'Select category'
                      : manualPicker === 'metal_type'
                        ? 'Select metal type'
                        : 'Select purity'}
                </Text>
                <Pressable
                  onPress={() => setManualPicker(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close manual product picker"
                >
                  <Text className="text-xl font-bold text-slate-500">×</Text>
                </Pressable>
              </View>
              {manualPicker === 'product_name' && isLoadingProductNames ? (
                <View className="gap-3 py-4">
                  {[0, 1, 2, 3].map(index => (
                    <AdminSkeleton key={index} className="h-10 w-full rounded-lg" />
                  ))}
                </View>
              ) : manualPicker === 'product_name' && productNamesError ? (
                <View className="gap-3 py-4">
                  <Text className="text-sm text-rose-700">{productNamesError}</Text>
                  <ActionButton
                    label="Retry loading saved names"
                    onPress={() => { loadBillingProductNames(); }}
                    secondary
                  />
                </View>
              ) : manualPicker === 'category' && exchangeCategoryError ? (
                <View className="gap-3 py-4">
                  <Text className="text-sm text-rose-700">{exchangeCategoryError}</Text>
                  <ActionButton
                    label="Retry loading categories"
                    onPress={() => { loadExchangeCategories(); }}
                    secondary
                  />
                </View>
              ) : manualPicker !== 'category' &&
                manualPicker !== 'product_name' &&
                exchangeMetalError ? (
                <View className="gap-3 py-4">
                  <Text className="text-sm text-rose-700">{exchangeMetalError}</Text>
                  <ActionButton
                    label="Retry loading metals"
                    onPress={() => { loadExchangeMetals(); }}
                    secondary
                  />
                </View>
              ) : manualPickerOptions.length ? (
                <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {manualPickerOptions.map(option => (
                    <Pressable
                      key={option.value || option.label}
                      onPress={() => selectManualOption(option.value)}
                      className="border-b border-slate-100 py-3"
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${option.label}`}
                    >
                      <Text className="text-sm font-semibold text-slate-800">{option.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : (
                <Text className="py-6 text-center text-sm text-slate-500">
                  {manualPicker === 'product_name'
                    ? 'No active saved product names are available.'
                    : manualPicker === 'purity'
                      ? 'No purity options are configured for this metal.'
                      : `No ${manualPicker === 'category' ? 'categories' : 'metal types'} are available.`}
                </Text>
              )}
            </View>
          </View>
        ) : null}

        {exchangePicker !== null ? (
          <View className="absolute inset-0 z-50 justify-center bg-black/50 px-6">
            <Pressable
              className="absolute inset-0"
              onPress={() => setExchangePicker(null)}
              accessibilityRole="button"
              accessibilityLabel="Close exchange item picker"
            />
            <View className="max-h-[70%] rounded-2xl bg-white p-4">
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-base font-extrabold text-slate-900">
                  Select {exchangePicker.field === 'category' ? 'category' : exchangePicker.field === 'metal_type' ? 'metal type' : 'purity'}
                </Text>
                <Pressable
                  onPress={() => setExchangePicker(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close exchange item picker"
                >
                  <Text className="text-xl font-bold text-slate-500">×</Text>
                </Pressable>
              </View>
              {exchangePicker.field === 'category' && exchangeCategoryError ? (
                <View className="gap-3 py-4">
                  <Text className="text-sm text-rose-700">{exchangeCategoryError}</Text>
                  <ActionButton
                    label="Retry loading categories"
                    onPress={() => { loadExchangeCategories(); }}
                    secondary
                  />
                </View>
              ) : exchangePicker.field !== 'category' && exchangeMetalError ? (
                <View className="gap-3 py-4">
                  <Text className="text-sm text-rose-700">{exchangeMetalError}</Text>
                  <ActionButton
                    label="Retry loading metals"
                    onPress={() => { loadExchangeMetals(); }}
                    secondary
                  />
                </View>
              ) : exchangePickerOptions.length ? (
                <ScrollView nestedScrollEnabled>
                  {exchangePickerOptions.map(option => (
                    <Pressable
                      key={option}
                      onPress={() => selectExchangeOption(option)}
                      className="border-b border-slate-100 py-3"
                      accessibilityRole="button"
                    >
                      <Text className="text-sm font-semibold text-slate-800">{option}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : (
                <Text className="py-6 text-center text-sm text-slate-500">
                  {exchangePicker.field === 'purity'
                    ? 'No purity options are configured for this metal.'
                    : `No ${exchangePicker.field === 'category' ? 'categories' : 'metal types'} are available.`}
                </Text>
              )}
            </View>
          </View>
        ) : null}

        {billStep === 1 && !showProductPreview ? (
          <View className="border-t border-slate-200 bg-white px-4 py-3">
            <View className="flex-row gap-3">
              <Pressable
                onPress={() => setShowProductPreview(true)}
                className="flex-1 items-center rounded-xl border border-primary bg-white py-3"
                accessibilityRole="button"
                accessibilityLabel="Preview selected products"
              >
                <Text className="text-sm font-bold text-primary">
                  Preview
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!products.length) {
                    Alert.alert('Products required', 'Add at least one product to continue.');
                    return;
                  }
                  setShowProductPicker(false);
                  setBillStep(2);
                }}
                disabled={!products.length}
                className={`flex-1 items-center rounded-xl py-3 ${
                  products.length ? 'bg-primary' : 'bg-slate-300'
                }`}
                accessibilityRole="button"
              >
                <Text className="text-sm font-bold text-white">Next</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Modal
          visible={showCustomerPicker}
          transparent
          animationType="slide"
          onRequestClose={() => setShowCustomerPicker(false)}
        >
          <View className="flex-1 justify-end bg-black/45">
            <Pressable
              className="absolute inset-0"
              onPress={() => setShowCustomerPicker(false)}
              accessibilityRole="button"
              accessibilityLabel="Close saved customer picker"
            />
            <View className="max-h-[82%] rounded-t-3xl bg-white px-4 pb-8 pt-5">
              <View className="mb-3 flex-row items-center justify-between">
                <View>
                  <Text className="text-base font-extrabold text-slate-900">Choose saved customer</Text>
                  <Text className="mt-1 text-[10px] text-slate-500">Search by name, phone, or email.</Text>
                </View>
                <Pressable
                  onPress={() => setShowCustomerPicker(false)}
                  className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                  accessibilityRole="button"
                  accessibilityLabel="Close saved customer picker"
                >
                  <Text className="text-lg font-bold text-slate-500">×</Text>
                </Pressable>
              </View>
              <TextInput
                value={customerSearch}
                onChangeText={setCustomerSearch}
                placeholder="Search name or phone"
                placeholderTextColor="#94A3B8"
                className="mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-800"
                accessibilityLabel="Search saved customers"
              />
              <Pressable
                onPress={() => selectCustomer()}
                className="mb-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3"
                accessibilityRole="button"
                accessibilityLabel="Use manual customer entry"
              >
                <Text className="text-xs font-bold text-emerald-800">Manual entry</Text>
                <Text className="mt-0.5 text-[10px] text-emerald-700">Keep or enter customer details manually.</Text>
              </Pressable>
              {customersError ? (
                <View className="gap-3 rounded-xl border border-rose-100 bg-rose-50 p-3">
                  <Text className="text-xs text-rose-700">{customersError}</Text>
                  <ActionButton
                    label="Retry loading customers"
                    onPress={() => { loadCustomers(); }}
                    secondary
                  />
                </View>
              ) : isLoadingCustomers ? (
                <View className="flex-row items-center justify-center gap-2 py-6">
                  <ActivityIndicator color="#004D40" />
                  <Text className="text-xs text-slate-500">Loading saved customers…</Text>
                </View>
              ) : (
                <ScrollView className="shrink" nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {filteredCustomers.map(savedCustomer => {
                    const name = savedCustomer.full_name || savedCustomer.name || 'Customer';
                    const phone = savedCustomer.mobile || savedCustomer.phone || '';
                    const selected = String(customer.customer_id) === String(savedCustomer.id);
                    return (
                      <Pressable
                        key={String(savedCustomer.id)}
                        onPress={() => selectCustomer(savedCustomer)}
                        className={`mb-2 rounded-xl border p-3 ${
                          selected ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'
                        }`}
                        accessibilityRole="button"
                        accessibilityLabel={`Select saved customer ${name}`}
                        accessibilityState={{ selected }}
                      >
                        <View className="flex-row items-center">
                          <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-emerald-100">
                            <Text className="text-sm font-extrabold text-emerald-800">
                              {name.trim().slice(0, 1).toUpperCase()}
                            </Text>
                          </View>
                          <View className="min-w-0 flex-1">
                            <Text className="text-sm font-bold text-slate-800">{name}</Text>
                            <Text className="mt-0.5 text-[10px] text-slate-500">
                              {[phone, savedCustomer.email].filter(Boolean).join(' · ') || 'No contact details'}
                            </Text>
                          </View>
                          {selected ? <Text className="text-sm font-extrabold text-emerald-700">✓</Text> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                  {filteredCustomers.length === 0 ? (
                    <Text className="py-5 text-center text-xs text-slate-500">
                      {savedCustomers.length ? 'No customers match your search.' : 'No saved customers found.'}
                    </Text>
                  ) : null}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>

      </View>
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
            onRefresh={() => { loadBills(true); }}
            tintColor="#004D40"
            colors={['#004D40']}
          />
        }
      >
        {isLoading ? (
          <View className="flex-row flex-wrap justify-between">
            {[0, 1].map(index => (
              <AdminSkeleton
                key={index}
                className="mb-3 h-[108px] w-[48.5%] rounded-[18px]"
              />
            ))}
          </View>
        ) : (
          <View className="flex-row flex-wrap justify-between">
            <AdminStatCard
              label="Total billed"
              value={currency(totalBilled)}
              icon="fund"
              tone="green"
              detail={`${bills.length} bills`}
            />
            <AdminStatCard
              label="Today"
              value={currency(todayBilled)}
              icon="calendar"
              tone="blue"
              detail="Today’s sales"
            />
          </View>
        )}

        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-center rounded-xl border border-slate-200 bg-slate-50 px-3">
            <Ionicons name="search-outline" size={18} color="#64748B" />
            <TextInput
              className="ml-2 min-h-11 flex-1 text-sm text-slate-800"
              value={search}
              onChangeText={setSearch}
              placeholder="Search invoice, customer, phone..."
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Search bills"
            />
            {search ? (
              <Pressable
                onPress={() => setSearch('')}
                className="ml-2 h-7 w-7 items-center justify-center rounded-full bg-slate-200"
                accessibilityRole="button"
                accessibilityLabel="Clear bill search"
              >
                <Ionicons name="close" size={15} color="#475569" />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setShowPaymentFilter(true)}
            className="min-h-12 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5"
            accessibilityRole="button"
            accessibilityLabel={`Payment filter: ${paymentFilterLabel}`}
          >
            <View>
              <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Payment type</Text>
              <Text className="mt-0.5 text-xs font-semibold text-slate-800">{paymentFilterLabel}</Text>
            </View>
            <Ionicons name="chevron-down-outline" size={17} color="#64748B" />
          </Pressable>
          <View className="flex-row gap-2">
            <Pressable
              onPress={importBillsFromExcel}
              disabled={isImporting || isExporting || isCatalogLoading}
              className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 disabled:opacity-50"
              accessibilityRole="button"
              accessibilityLabel="Import bills from Excel"
            >
              <Ionicons name="cloud-upload-outline" size={18} color="#334155" />
              <Text className="text-xs font-bold text-slate-700">
                {isImporting ? 'Importing…' : isCatalogLoading ? 'Loading products…' : 'Import Excel'}
              </Text>
            </Pressable>
            <Pressable
              onPress={exportBills}
              disabled={!filteredBills.length || isImporting || isExporting}
              className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 disabled:opacity-50"
              accessibilityRole="button"
              accessibilityLabel="Export filtered bills to Excel"
            >
              <Ionicons name="cloud-download-outline" size={18} color="#166534" />
              <Text className="text-xs font-bold text-emerald-800">
                {isExporting ? 'Exporting…' : 'Export Excel'}
              </Text>
            </Pressable>
          </View>
        </View>

        {loadError ? (
          <View className="gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-semibold text-rose-800">{loadError}</Text>
            <ActionButton label="Retry" onPress={() => { loadBills(); }} secondary />
          </View>
        ) : null}

        {isLoading ? (
          <View className="gap-3">
            {[0, 1, 2].map(index => (
              <View
                key={index}
                className="gap-3 rounded-2xl border border-slate-200 bg-white p-4"
              >
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1 gap-2">
                    <AdminSkeleton className="h-3 w-1/3 rounded" />
                    <AdminSkeleton className="h-5 w-1/2 rounded" />
                    <AdminSkeleton className="h-4 w-2/3 rounded" />
                  </View>
                  <AdminSkeleton className="h-6 w-24 rounded-full" />
                </View>
                <View className="flex-row justify-between border-t border-slate-100 pt-3">
                  <View className="gap-2">
                    <AdminSkeleton className="h-3 w-20 rounded" />
                    <AdminSkeleton className="h-3 w-28 rounded" />
                  </View>
                  <AdminSkeleton className="h-6 w-24 rounded" />
                </View>
                <View className="flex-row justify-end gap-2">
                  <AdminSkeleton className="h-9 w-20 rounded-lg" />
                  <AdminSkeleton className="h-9 w-20 rounded-lg" />
                  <AdminSkeleton className="h-9 w-20 rounded-lg" />
                </View>
              </View>
            ))}
          </View>
        ) : filteredBills.length ? (
          <View className="gap-3">
            {filteredBills.map(bill => {
              const billCustomers = decodeArray<RecordValue>(bill.customers);
              const billProducts = decodeArray<RecordValue>(bill.products);
              const customerName = billCustomers.map(item => item.name).filter(Boolean).join(', ');
              const customerPhone = billCustomers
                .map(item => String(item.phone || ''))
                .filter(Boolean)
                .join(', ');
              const paidAmount = getNumber(bill.paid_amount);
              const dueAmount = Math.max(0, getNumber(bill.balance_due));
              const paymentStatus = dueAmount === 0 ? 'Paid in full' : paidAmount > 0 ? 'Partially paid' : 'Payment due';
              const customerInitial = customerName.trim().slice(0, 1).toUpperCase() || 'C';
              return (
                <View key={bill.id} className="relative overflow-hidden rounded-3xl border border-[#E8D39D] bg-[#FFFDF8] shadow-sm">
                  <View className="absolute bottom-4 left-0 top-4 w-1 rounded-r-full bg-primary" />
                  <View className="gap-3 p-4 pl-5">
                    <View className="flex-row items-center gap-3">
                      <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary">
                        <Ionicons name="receipt-outline" size={20} color="#F6D878" />
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-[9px] font-extrabold uppercase tracking-[1.5px] text-amber-700">Invoice</Text>
                        <Text className="mt-0.5 text-sm font-black text-[#064A36]" numberOfLines={1}>
                          {bill.invoice_no || `Bill #${bill.id}`}
                        </Text>
                        <Text className="mt-0.5 text-[10px] font-medium text-slate-500">
                          {formatDate(bill.created_at)}
                        </Text>
                      </View>
                      <View className={`rounded-xl border px-2.5 py-2 ${
                        bill.payment_type === 'EXCHANGE_GOLD'
                          ? 'border-amber-200 bg-amber-50'
                          : 'border-emerald-200 bg-emerald-50'
                      }`}>
                        <Text className={`text-[9px] font-extrabold uppercase tracking-wide ${
                          bill.payment_type === 'EXCHANGE_GOLD' ? 'text-amber-800' : 'text-emerald-800'
                        }`}>
                          {bill.payment_type === 'EXCHANGE_GOLD' ? 'Exchange' : 'Full payment'}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row items-center rounded-2xl border border-emerald-100 bg-white p-3">
                      <View className="mr-3 h-11 w-11 items-center justify-center rounded-full border border-emerald-100 bg-emerald-50">
                        <Text className="text-base font-black text-primary">{customerInitial}</Text>
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-sm font-extrabold text-slate-900" numberOfLines={1}>
                          {customerName || 'No customer details'}
                        </Text>
                        {customerPhone ? (
                          <Text className="mt-1 text-[10px] font-medium text-slate-500" numberOfLines={1}>
                            {customerPhone}
                          </Text>
                        ) : (
                          <Text className="mt-1 text-[10px] text-slate-400">Customer contact unavailable</Text>
                        )}
                      </View>
                      <View className="ml-2 rounded-lg bg-slate-50 px-2 py-1.5">
                        <Text className="text-[9px] font-bold text-slate-600">
                          {billProducts.length} item{billProducts.length === 1 ? '' : 's'}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row gap-2">
                      <View className="flex-1 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                        <Text className="text-[9px] font-bold uppercase tracking-wide text-emerald-700">Paid</Text>
                        <Text className="mt-1 text-xs font-extrabold text-emerald-900">{currency(paidAmount)}</Text>
                      </View>
                      <View className={`flex-1 rounded-xl border p-3 ${
                        dueAmount > 0 ? 'border-amber-100 bg-amber-50/80' : 'border-slate-100 bg-slate-50'
                      }`}>
                        <Text className={`text-[9px] font-bold uppercase tracking-wide ${
                          dueAmount > 0 ? 'text-amber-700' : 'text-slate-500'
                        }`}>Balance due</Text>
                        <Text className={`mt-1 text-xs font-extrabold ${
                          dueAmount > 0 ? 'text-amber-900' : 'text-slate-700'
                        }`}>{currency(dueAmount)}</Text>
                      </View>
                    </View>

                    <View className="flex-row items-center justify-between rounded-2xl bg-primary px-4 py-3">
                      <View>
                        <Text className="text-[9px] font-extrabold uppercase tracking-[1.5px] text-emerald-100">Invoice total</Text>
                        <Text className="mt-0.5 text-[10px] font-semibold text-emerald-100">{paymentStatus}</Text>
                      </View>
                      <Text className="text-lg font-black text-accent-light">{currency(bill.total_amount)}</Text>
                    </View>
                  </View>

                  <View className="flex-row flex-wrap items-center justify-end gap-2 border-t border-amber-100 bg-white px-4 py-3">
                    <SmallAction
                      label={printingBillId === String(bill.id) ? 'Printing bill' : 'Print bill'}
                      icon="print-outline"
                      onPress={() => {
                        printBill(bill).catch(printError => {
                          console.error('Failed to start bill printing:', printError);
                        });
                      }}
                      color="blue"
                      disabled={printingBillId === String(bill.id)}
                    />
                    {getNumber(bill.balance_due) > 0 ? (
                      <SmallAction
                        label="Collect payment"
                        icon="cash-outline"
                        onPress={() => openPayment(bill)}
                        color="emerald"
                      />
                    ) : null}
                    {getNumber(bill.paid_amount) > 0 ? (
                      <SmallAction
                        label="Refund payment"
                        icon="return-up-back-outline"
                        onPress={() => openPayment(bill, 'REFUND')}
                        color="rose"
                      />
                    ) : null}
                    {getNumber(bill.paid_amount) === 0 ? (
                      <SmallAction
                        label="Edit bill"
                        icon="create-outline"
                        onPress={() => openEditBill(bill)}
                        color="amber"
                      />
                    ) : null}
                    <SmallAction
                      label="Delete bill"
                      icon="trash-outline"
                      onPress={() => deleteBill(bill)}
                      color="rose"
                    />
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View className="items-center rounded-2xl border border-slate-200 bg-white px-5 py-10">
            <Text className="text-base font-bold text-slate-800">
              {bills.length ? 'No bills match your search' : 'No bills yet'}
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500">
              Create a bill to add catalog products and record a sale.
            </Text>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={showPaymentFilter}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPaymentFilter(false)}
      >
        <View className="flex-1 justify-end bg-black/45">
          <Pressable
            className="absolute inset-0"
            onPress={() => setShowPaymentFilter(false)}
            accessibilityRole="button"
            accessibilityLabel="Close payment filter"
          />
          <View className="rounded-t-3xl bg-white px-4 pb-8 pt-5">
            <View className="mb-3 flex-row items-center justify-between">
              <View>
                <Text className="text-base font-extrabold text-slate-900">Payment type</Text>
                <Text className="mt-1 text-[10px] text-slate-500">Choose which bills to show.</Text>
              </View>
              <Pressable
                onPress={() => setShowPaymentFilter(false)}
                className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                accessibilityRole="button"
                accessibilityLabel="Close payment filter"
              >
                <Ionicons name="close" size={18} color="#64748B" />
              </Pressable>
            </View>
            {([
              { label: 'All payments', value: 'ALL' },
              { label: 'Full payment', value: 'FULL_PAYMENT' },
              { label: 'Exchange gold', value: 'EXCHANGE_GOLD' },
            ] as const).map(option => {
              const isSelected = paymentFilter === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    setPaymentFilter(option.value);
                    setShowPaymentFilter(false);
                  }}
                  className={`mb-2 flex-row items-center justify-between rounded-xl border px-4 py-3 ${
                    isSelected ? 'border-primary bg-primary/10' : 'border-slate-200 bg-white'
                  }`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text className={`text-sm font-semibold ${
                    isSelected ? 'text-primary-dark' : 'text-slate-700'
                  }`}>
                    {option.label}
                  </Text>
                  {isSelected ? <Ionicons name="checkmark" size={18} color="#004D40" /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>

      <View className="absolute bottom-5 right-5 z-20">
        <PulseFab accessibilityLabel="Create new bill" onPress={openNewBill} />
      </View>
    </View>
  );
}

function SummaryRow({
  label,
  value,
  bold = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className={`text-sm ${bold ? 'font-extrabold text-slate-900' : 'text-slate-600'}`}>
        {label}
      </Text>
      <Text className={`text-sm ${bold ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-700'}`}>
        {value}
      </Text>
    </View>
  );
}

function SmallAction({
  label,
  icon,
  onPress,
  color,
  disabled = false,
}: {
  label: string;
  icon:
    | 'print-outline'
    | 'cash-outline'
    | 'return-up-back-outline'
    | 'create-outline'
    | 'trash-outline';
  onPress: () => void;
  color: 'emerald' | 'amber' | 'rose' | 'blue';
  disabled?: boolean;
}) {
  const colorClass = {
    emerald: 'bg-emerald-50',
    amber: 'bg-amber-50',
    rose: 'bg-rose-50',
    blue: 'bg-sky-50',
  }[color];
  const iconColor = {
    emerald: '#166534',
    amber: '#92400E',
    rose: '#BE123C',
    blue: '#075985',
  }[color];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`h-10 w-10 items-center justify-center rounded-lg ${colorClass} ${disabled ? 'opacity-50' : ''}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={disabled ? 'Please wait for the current action to finish.' : undefined}
    >
      {disabled ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : (
        <Ionicons name={icon} size={19} color={iconColor} />
      )}
    </Pressable>
  );
}
