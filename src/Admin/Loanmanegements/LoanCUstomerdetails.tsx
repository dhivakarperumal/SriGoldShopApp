import {
  useEffect,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Alert } from '../../Components/AppAlert';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';
import api, { API_BASE_URL } from '../../api';
import type { LoanCustomer } from './CreateCustomers';

type CustomerDocument = {
  id: string | number;
  document_type: string;
  document_side?: string;
  original_name: string;
  file_ref: string;
  file_size?: number | string;
};

type CustomerLoan = {
  id: string | number;
  loan_number?: string;
  gold_pledge_number?: string;
  principal_amount?: number | string;
  maturity_date?: string;
  loan_status?: string;
};

type CustomerBill = {
  id: string | number;
  invoice_no?: string;
  customers?: unknown;
  user_id?: string | number;
  total_amount?: number | string;
  paid_amount?: number | string;
  balance_due?: number | string;
  created_at?: string;
};

type CustomerTakeOrder = {
  id: string | number;
  order_no?: string;
  customer_id?: string | number;
  customer?: { customer_id?: string | number; phone?: string };
  phone?: string;
  total_amount?: number | string;
  paid_amount?: number | string;
  advance_amount?: number | string;
  balance_due?: number | string;
  order_status?: string;
  created_at?: string;
};

type Props = {
  customerId: string | number;
  onBack: () => void;
  onEdit: (customer: LoanCustomer) => void;
  onOpenBilling?: (billId: string | number) => void;
};

type CustomerDetailTab =
  | 'personal'
  | 'guarantor'
  | 'documents'
  | 'loans'
  | 'billing'
  | 'take-orders';

const DOCUMENT_LABELS: Record<string, string> = {
  aadhaar: 'Aadhaar Card',
  pan: 'PAN Card',
  voter_id: 'Voter ID Card',
  driving_license: 'Driving Licence',
  passport: 'Passport',
  ration_card: 'Ration Card',
  other: 'Other Government-Issued ID',
};

const formatDate = (value?: string, includeTime = false) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? '—'
    : date.toLocaleString(
        'en-IN',
        includeTime
          ? { dateStyle: 'medium', timeStyle: 'short' }
          : { dateStyle: 'medium' },
      );
};

const formatCurrency = (value: unknown) => {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : '—';
};

const getNumber = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const phoneDigits = (value: unknown) => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
};

const decodeBillingCustomers = (value: unknown): Array<{ phone?: string }> => {
  if (Array.isArray(value)) return value as Array<{ phone?: string }>;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as Array<{ phone?: string }> : [];
  } catch {
    return [];
  }
};

const getErrorMessage = (error: unknown) => {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return 'Could not load customer details.';
};

const getPrivateUrl = (reference: string) => {
  if (/^https?:\/\//i.test(reference)) return reference;
  const serverUrl = API_BASE_URL.replace(/\/api\/?$/, '');
  return `${serverUrl}/${reference.replace(/^\/+/, '')}`;
};

const encodeBase64 = (bytes: Uint8Array) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    encoded += alphabet[Math.floor(first / 4)];
    encoded += alphabet[(first % 4) * 16 + Math.floor((second ?? 0) / 16)];
    encoded += second === undefined
      ? '=='
      : `${alphabet[(second % 16) * 4 + Math.floor((third ?? 0) / 64)]}${third === undefined ? '=' : alphabet[third % 64]}`;
  }
  return encoded;
};

function LoanCUstomerdetails({ customerId, onBack, onEdit, onOpenBilling }: Props) {
  const [customer, setCustomer] = useState<LoanCustomer | null>(null);
  const [documents, setDocuments] = useState<CustomerDocument[]>([]);
  const [loans, setLoans] = useState<CustomerLoan[]>([]);
  const [billingOrders, setBillingOrders] = useState<CustomerBill[]>([]);
  const [takeOrders, setTakeOrders] = useState<CustomerTakeOrder[]>([]);
  const [billingLoading, setBillingLoading] = useState(true);
  const [takeOrdersLoading, setTakeOrdersLoading] = useState(true);
  const [billingError, setBillingError] = useState('');
  const [takeOrdersError, setTakeOrdersError] = useState('');
  const [photoToken, setPhotoToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openingDocumentId, setOpeningDocumentId] = useState<string | number | null>(null);
  const [activeTab, setActiveTab] = useState<CustomerDetailTab>('personal');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api.get(`/loan-customers/${customerId}`),
      api.get(`/loan-customers/${customerId}/documents`),
      api.get(`/customers/${customerId}/loans`),
      AsyncStorage.getItem('userToken'),
    ])
      .then(([customerResponse, documentsResponse, loansResponse, token]) => {
        if (!Array.isArray(documentsResponse.data) || !Array.isArray(loansResponse.data)) {
          throw new Error('The server returned invalid customer documents or loan history.');
        }
        if (!active) return;
        setCustomer(customerResponse.data as LoanCustomer);
        setDocuments(documentsResponse.data as CustomerDocument[]);
        setLoans(loansResponse.data as CustomerLoan[]);
        setPhotoToken(token || '');
      })
      .catch(loadError => {
        console.error('Failed to load loan customer details:', loadError);
        if (active) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId]);

  useEffect(() => {
    let active = true;
    setBillingLoading(true);
    setBillingError('');
    api.get('/billings')
      .then(({ data }) => {
        const records = Array.isArray(data)
          ? data
          : data && typeof data === 'object' && Array.isArray(data.data)
            ? data.data
            : null;
        if (!Array.isArray(records)) throw new Error('The server returned invalid billing orders.');
        if (active) setBillingOrders(records as CustomerBill[]);
      })
      .catch(billingLoadError => {
        console.error('Failed to load customer billing orders:', billingLoadError);
        if (active) setBillingError(getErrorMessage(billingLoadError));
      })
      .finally(() => {
        if (active) setBillingLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setTakeOrdersLoading(true);
    setTakeOrdersError('');
    api.get('/tack-orders')
      .then(({ data }) => {
        const records = Array.isArray(data)
          ? data
          : data && typeof data === 'object' && Array.isArray(data.data)
            ? data.data
            : null;
        if (!Array.isArray(records)) throw new Error('The server returned invalid take orders.');
        if (active) setTakeOrders(records as CustomerTakeOrder[]);
      })
      .catch(takeOrdersLoadError => {
        console.error('Failed to load customer take orders:', takeOrdersLoadError);
        if (active) setTakeOrdersError(getErrorMessage(takeOrdersLoadError));
      })
      .finally(() => {
        if (active) setTakeOrdersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openDocument = async (document: CustomerDocument) => {
    setOpeningDocumentId(document.id);
    try {
      const { data } = await api.get(document.file_ref, { responseType: 'arraybuffer' });
      const bytes = new Uint8Array(data as ArrayBuffer);
      const base64 = encodeBase64(bytes);
      const fileName = document.original_name.toLowerCase();
      const contentType = fileName.endsWith('.pdf')
        ? 'application/pdf'
        : fileName.endsWith('.png')
          ? 'image/png'
          : 'image/jpeg';
      await Linking.openURL(`data:${contentType};base64,${base64}`);
    } catch (openError) {
      console.error('Failed to open loan customer KYC document:', openError);
      Alert.alert('Document unavailable', getErrorMessage(openError));
    } finally {
      setOpeningDocumentId(null);
    }
  };

  if (loading) {
    return (
      <ScreenShell onBack={onBack} title="Customer Details">
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#004D40" />
          <Text className="mt-3 text-sm text-slate-500">Loading customer details…</Text>
        </View>
      </ScreenShell>
    );
  }

  if (error || !customer) {
    return (
      <ScreenShell onBack={onBack} title="Customer Details">
        <View className="flex-1 items-center justify-center px-5">
          <Text className="text-center text-sm text-rose-700">
            {error || 'Customer not found.'}
          </Text>
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            className="mt-4 rounded-xl bg-primary px-5 py-3"
          >
            <Text className="text-sm font-bold text-white">Back to customers</Text>
          </Pressable>
        </View>
      </ScreenShell>
    );
  }

  const activeLoans = loans.filter(loan => loan.loan_status?.toLowerCase() === 'active');
  const customerPhone = phoneDigits(customer.mobile);
  const customerUserId = (customer as LoanCustomer & { user_id?: string | number }).user_id;
  const billingOrdersForCustomer = billingOrders.filter(bill => {
    if (customerUserId != null && String(bill.user_id) === String(customerUserId)) return true;
    return bill.user_id == null
      && customerPhone.length > 0
      && decodeBillingCustomers(bill.customers).some(billingCustomer =>
        phoneDigits(billingCustomer.phone) === customerPhone,
      );
  });
  const takeOrdersForCustomer = takeOrders.filter(order => (
    String(order.customer_id) === String(customer.id)
    || String(order.customer?.customer_id) === String(customer.id)
    || (
      order.customer_id == null
      && customerPhone.length > 0
      && phoneDigits(order.customer?.phone || order.phone) === customerPhone
    )
  ));
  const address = [
    customer.address,
    customer.city,
    customer.district,
    customer.state,
    customer.pincode,
  ]
    .filter(Boolean)
    .join(', ');
  const metadataCustomer = customer as LoanCustomer & {
    created_at?: string;
    updated_at?: string;
  };
  const detailTabs: {
    id: CustomerDetailTab;
    title: string;
    count?: number;
  }[] = [
    { id: 'personal', title: 'Personal & Contact' },
    { id: 'guarantor', title: 'Guarantor / Surety' },
    { id: 'documents', title: 'KYC Documents', count: documents.length },
    { id: 'loans', title: 'Loan History', count: loans.length },
    { id: 'billing', title: 'Billing Orders', count: billingOrdersForCustomer.length },
    { id: 'take-orders', title: 'Take Orders', count: takeOrdersForCustomer.length },
  ];
  const activeTabTitle = detailTabs.find(tab => tab.id === activeTab)?.title || 'Customer sections';

  return (
    <ScreenShell onBack={onBack} title="Customer Details">
      <View className="flex-1">
      <ScrollView contentContainerClassName="gap-4 p-4 pb-8">
        <View className="rounded-2xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-center">
            {customer.photo_url ? (
              <Image
                source={{
                  uri: getPrivateUrl(customer.photo_url),
                  headers: photoToken ? { Authorization: `Bearer ${photoToken}` } : undefined,
                }}
                className="h-16 w-16 rounded-full bg-slate-100"
                resizeMode="cover"
              />
            ) : (
              <View className="h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
                <Text className="text-2xl font-extrabold text-primary">
                  {customer.full_name.trim().charAt(0).toUpperCase() || '?'}
                </Text>
              </View>
            )}
            <View className="ml-3 min-w-0 flex-1">
              <Text className="text-[10px] font-bold uppercase tracking-widest text-primary">
                Customer profile
              </Text>
              <Text className="mt-1 text-lg font-extrabold text-slate-900">
                {customer.full_name}
              </Text>
              <Text className="mt-1 text-[11px] text-slate-500">
                Code: {customer.customer_code || '—'} · ID: {customer.id}
              </Text>
            </View>
          </View>
          <View className="mt-4 flex-row items-center justify-between">
            <KycBadge status={customer.kyc_status || 'Pending'} />
            <Pressable
              onPress={() => onEdit(customer)}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${customer.full_name}`}
              className="flex-row items-center rounded-xl bg-primary px-3.5 py-2.5"
            >
              <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <Text className="ml-2 text-xs font-bold text-white">Edit</Text>
            </Pressable>
          </View>
        </View>
        <View className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <Pressable
            onPress={() => setIsSidebarOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open customer sections sidebar"
            className="flex-row items-center px-4 py-3.5"
          >
            <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-emerald-50">
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M4 6h16M4 12h16M4 18h16"
                  stroke="#004D40"
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              </Svg>
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Customer sections
              </Text>
              <Text className="mt-0.5 text-sm font-extrabold text-slate-900">
                {activeTabTitle}
              </Text>
            </View>
          </Pressable>
        </View>

        {activeTab === 'personal' ? (
        <DetailSection title="Personal & contact details">
          <Detail label="Full name" value={customer.full_name} />
          <Detail label="Customer type" value={customer.customer_type} />
          <Detail label="Primary mobile" value={customer.mobile} />
          <Detail label="Alternate mobile" value={customer.alternate_mobile} />
          <Detail label="Email" value={customer.email} />
          <Detail label="Date of birth" value={formatDate(customer.date_of_birth)} />
          <Detail label="Gender" value={customer.gender} />
          <Detail label="Occupation" value={customer.occupation} />
          <Detail label="KYC status" value={customer.kyc_status} />
          <Detail label="Residential address" value={address || 'Address not provided'} />
          <Detail label="Internal notes" value={customer.notes} />
          <Detail label="Customer since" value={formatDate(metadataCustomer.created_at, true)} />
          <Detail label="Last updated" value={formatDate(metadataCustomer.updated_at, true)} />
        </DetailSection>
        ) : null}

        {activeTab === 'guarantor' ? (
        <DetailSection title="Guarantor / surety details">
          <Detail label="Guarantor name" value={customer.guarantor_name} />
          <Detail label="Guarantor mobile" value={customer.guarantor_mobile} />
          <Detail label="Guarantor email" value={customer.guarantor_email} />
          <Detail label="Relationship" value={customer.guarantor_relationship} />
          <Detail label="Guarantor address" value={customer.guarantor_address} />
        </DetailSection>
        ) : null}

        {activeTab === 'documents' ? (
        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-sm font-extrabold text-slate-900">
            KYC documents ({documents.length})
          </Text>
          {documents.length === 0 ? (
            <Text className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              No KYC documents uploaded.
            </Text>
          ) : (
            documents.map(document => (
              <View
                key={String(document.id)}
                className="flex-row items-center justify-between rounded-xl border border-slate-100 p-3"
              >
                <View className="mr-3 min-w-0 flex-1">
                  <Text className="text-xs font-bold text-slate-800">
                    {DOCUMENT_LABELS[document.document_type] || document.document_type} ·{' '}
                    {document.document_side || 'front'}
                  </Text>
                  <Text className="mt-1 text-[11px] text-slate-500" numberOfLines={1}>
                    {document.original_name}
                  </Text>
                  {document.file_size ? (
                    <Text className="mt-1 text-[10px] text-slate-400">
                      {(Number(document.file_size) / (1024 * 1024)).toFixed(2)} MB
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => openDocument(document)}
                  disabled={openingDocumentId === document.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${document.original_name}`}
                  className="rounded-lg bg-emerald-50 px-3 py-2"
                >
                  <Text className="text-xs font-bold text-primary">
                    {openingDocumentId === document.id ? 'Opening…' : 'Open'}
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>
        ) : null}

        {activeTab === 'loans' ? (
        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-sm font-extrabold text-slate-900">Loan history</Text>
          <Text className="text-xs text-slate-500">
            {activeLoans.length} active loan{activeLoans.length === 1 ? '' : 's'} · {loans.length} total
          </Text>
          {loans.length === 0 ? (
            <Text className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              No loans found for this customer.
            </Text>
          ) : (
            loans.map(loan => (
              <View key={String(loan.id)} className="gap-1.5 rounded-xl border border-slate-100 p-3">
                <Text className="text-sm font-bold text-primary">
                  {loan.loan_number || `Loan ${loan.id}`}
                </Text>
                <Detail label="Pledge number" value={loan.gold_pledge_number} />
                <Detail label="Principal" value={formatCurrency(loan.principal_amount)} />
                <Detail label="Maturity" value={formatDate(loan.maturity_date)} />
                <View className="flex-row items-center justify-between">
                  <Text className="text-[10px] font-semibold uppercase text-slate-500">Status</Text>
                  <Text className="text-xs font-bold text-slate-800">{loan.loan_status || '—'}</Text>
                </View>
              </View>
            ))
          )}
        </View>
        ) : null}

        {activeTab === 'billing' ? (
        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-sm font-extrabold text-slate-900">
            Billing orders ({billingOrdersForCustomer.length})
          </Text>
          {billingLoading ? (
            <View className="items-center py-4">
              <ActivityIndicator color="#004D40" />
            </View>
          ) : billingError ? (
            <Text className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{billingError}</Text>
          ) : billingOrdersForCustomer.length === 0 ? (
            <Text className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              No billing orders found for this customer.
            </Text>
          ) : (
            billingOrdersForCustomer.map(bill => {
              const paid = getNumber(bill.paid_amount);
              const due = getNumber(bill.balance_due);
              const status = due <= 0 ? 'Paid' : paid > 0 ? 'Partially paid' : 'Unpaid';
              return (
                <View key={String(bill.id)} className="rounded-xl border border-slate-100 p-3">
                  <View className="flex-row items-start justify-between">
                    <View className="min-w-0 flex-1">
                      <Text className="text-sm font-bold text-primary">
                        {bill.invoice_no || `BILL-${bill.id}`}
                      </Text>
                      <Text className="mt-1 text-[11px] text-slate-500">
                        {formatDate(bill.created_at, true)}
                      </Text>
                    </View>
                    <Text className="text-sm font-extrabold text-slate-900">
                      {formatCurrency(bill.total_amount)}
                    </Text>
                  </View>
                  <View className="mt-2 flex-row items-center justify-between">
                    <Text className="text-xs text-slate-600">{status}</Text>
                    {onOpenBilling ? (
                      <Pressable
                        onPress={() => onOpenBilling(bill.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`View billing order ${bill.invoice_no || bill.id}`}
                        className="rounded-lg bg-emerald-50 px-3 py-2"
                      >
                        <Text className="text-xs font-bold text-primary">View</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
        ) : null}

        {activeTab === 'take-orders' ? (
        <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-sm font-extrabold text-slate-900">
            Take orders ({takeOrdersForCustomer.length})
          </Text>
          {takeOrdersLoading ? (
            <View className="items-center py-4">
              <ActivityIndicator color="#004D40" />
            </View>
          ) : takeOrdersError ? (
            <Text className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{takeOrdersError}</Text>
          ) : takeOrdersForCustomer.length === 0 ? (
            <Text className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              No take orders found for this customer.
            </Text>
          ) : (
            takeOrdersForCustomer.map(order => (
              <View key={String(order.id)} className="gap-2 rounded-xl border border-slate-100 p-3">
                <View className="flex-row items-start justify-between">
                  <View className="min-w-0 flex-1">
                    <Text className="text-sm font-bold text-primary">
                      {order.order_no || `Take order ${order.id}`}
                    </Text>
                    <Text className="mt-1 text-[11px] text-slate-500">
                      {formatDate(order.created_at, true)}
                    </Text>
                  </View>
                  <Text className="text-sm font-extrabold text-slate-900">
                    {formatCurrency(order.total_amount)}
                  </Text>
                </View>
                <View className="flex-row flex-wrap justify-between gap-2">
                  <Detail label="Paid" value={formatCurrency(order.paid_amount ?? order.advance_amount)} />
                  <Detail label="Due" value={formatCurrency(order.balance_due)} />
                  <Detail label="Status" value={order.order_status || 'Order Placed'} />
                </View>
              </View>
            ))
          )}
        </View>
        ) : null}
      </ScrollView>
      {isSidebarOpen ? (
        <View className="absolute inset-0 z-30 flex-row">
          <Pressable
            onPress={() => setIsSidebarOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close customer sections sidebar"
            className="absolute inset-0 bg-slate-950/50"
          />
          <View className="h-full w-72 max-w-[85%] bg-white shadow-2xl">
            <View className="bg-primary px-5 pb-5 pt-6">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-[10px] font-bold uppercase tracking-widest text-emerald-100">
                    Customer menu
                  </Text>
                  <Text className="mt-1 text-lg font-extrabold text-white">Details</Text>
                </View>
                <Pressable
                  onPress={() => setIsSidebarOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close sidebar"
                  className="h-10 w-10 items-center justify-center rounded-xl bg-white/15"
                >
                  <Text className="text-2xl font-light text-white">×</Text>
                </Pressable>
              </View>
              <Text className="mt-3 text-xs text-emerald-100" numberOfLines={1}>
                {customer.full_name}
              </Text>
            </View>
            <ScrollView className="flex-1" contentContainerClassName="gap-1 p-3">
              {detailTabs.map((tab, index) => {
                const selected = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      setActiveTab(tab.id);
                      setIsSidebarOpen(false);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    className={`flex-row items-center rounded-xl px-3 py-3.5 ${
                      selected ? 'bg-emerald-50' : 'bg-white'
                    }`}
                  >
                    <View
                      className={`mr-3 h-9 w-9 items-center justify-center rounded-xl ${
                        selected ? 'bg-primary' : 'bg-slate-100'
                      }`}
                    >
                      <Text className={`text-xs font-extrabold ${selected ? 'text-white' : 'text-slate-500'}`}>
                        {String(index + 1).padStart(2, '0')}
                      </Text>
                    </View>
                    <Text className={`flex-1 text-sm font-bold ${selected ? 'text-primary' : 'text-slate-700'}`}>
                      {tab.title}
                    </Text>
                    {tab.count !== undefined ? (
                      <Text
                        className={`min-w-7 rounded-full px-2 py-1 text-center text-[10px] font-extrabold ${
                          selected ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {tab.count}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}
      </View>
    </ScreenShell>
  );
}

function ScreenShell({
  onBack,
  title,
  children,
}: {
  onBack: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="flex-1 bg-background">
      <View className="h-14 flex-row items-center bg-primary px-4">
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back to loan customers"
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-emerald-900/40"
        >
          <Text className="text-xl font-bold text-white">‹</Text>
        </Pressable>
        <Text className="text-base font-extrabold text-white">{title}</Text>
      </View>
      <SafeAreaView className="flex-1" edges={['bottom', 'left', 'right']}>
        {children}
      </SafeAreaView>
    </View>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2.5 rounded-2xl border border-slate-200 bg-white p-4">
      <Text className="mb-1 text-sm font-extrabold text-slate-900">{title}</Text>
      {children}
    </View>
  );
}

function Detail({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <View className="rounded-xl border border-slate-100 bg-slate-50 p-3">
      <Text className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</Text>
      <Text className="mt-1 text-xs font-semibold text-slate-800">{value || '—'}</Text>
    </View>
  );
}

function KycBadge({ status }: { status: string }) {
  const color =
    status === 'Verified'
      ? 'bg-emerald-50 text-emerald-700'
      : status === 'Rejected'
        ? 'bg-rose-50 text-rose-700'
        : 'bg-amber-50 text-amber-700';
  return (
    <Text className={`rounded-full px-3 py-1.5 text-xs font-bold ${color}`}>
      KYC {status}
    </Text>
  );
}

export default LoanCUstomerdetails;