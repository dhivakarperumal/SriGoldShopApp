import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Alert } from '../../Components/AppAlert';
import api from '../../api';
import { getProductImageUrl } from '../../utils/productImage';
import PulseFab from '../Componets/PulseFab';
import AdminSkeleton from '../Components/AdminSkeleton';
import AdminStatCard from '../Components/AdminStatCard';

type RecordValue = Record<string, unknown>;
type DetailIconName = 'calendar' | 'chevron' | 'customer' | 'edit' | 'phone' | 'products' | 'reference' | 'summary';
type OrderCustomer = RecordValue & {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
};
type TakeOrderItem = RecordValue & {
  product_id?: number | string;
  product_name?: string;
  quantity?: number | string;
  price?: number | string;
  total_price?: number | string;
  variant_color?: string;
  variant_size?: string;
  image?: string;
};
export type TakeOrder = RecordValue & {
  id: number | string;
  order_no?: string;
  customer: OrderCustomer;
  items: TakeOrderItem[];
  order_status?: string;
  payment_status?: string;
  total_amount?: number | string;
  paid_amount?: number | string;
  advance_amount?: number | string;
  balance_due?: number | string;
  sub_total?: number | string;
  gst_amount?: number | string;
  discount_amount?: number | string;
  created_at?: string;
};

const ORDER_STATUSES = ['Order Placed', 'Confirmed', 'Ready'];
const STATUS_FILTERS = ['All statuses', ...ORDER_STATUSES, 'Billing Pending', 'Completed'];
const PAYMENT_FILTERS = ['All payments', 'Paid', 'Partial', 'Unpaid'];

const parseObject = (value: unknown, label: string): RecordValue => {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      throw new TypeError(`This order has invalid ${label}.`);
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError(`This order has invalid ${label}.`);
  }
  return parsed as RecordValue;
};

const parseOrder = (value: unknown): TakeOrder => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('The server returned an invalid take order.');
  }
  const record = value as RecordValue;
  const customer = parseObject(record.customer, 'customer details');
  let items = record.items;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items) as unknown;
    } catch {
      throw new TypeError('This order has invalid product details.');
    }
  }
  if (!Array.isArray(items)) {
    throw new TypeError('This order has invalid product details.');
  }
  if (!(typeof record.id === 'number' || typeof record.id === 'string')) {
    throw new TypeError('The server returned an order without an ID.');
  }
  return { ...record, id: record.id, customer, items: items as TakeOrderItem[] };
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (typeof error !== 'object' || error === null) return fallback;
  if ('response' in error && typeof error.response === 'object' && error.response !== null) {
    const response = error.response;
    if ('data' in response && typeof response.data === 'object' && response.data !== null) {
      const data = response.data;
      if ('message' in data && typeof data.message === 'string') return data.message;
    }
  }
  if ('message' in error && typeof error.message === 'string') return error.message;
  return fallback;
};

const getNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown): string =>
  `₹${getNumber(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const formatDate = (value?: string): string => {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const getOrderStatus = (order: TakeOrder): string =>
  order.order_status === 'Bill Completed' ? 'Completed' : order.order_status || 'Order Placed';

const getPaymentStatus = (order: TakeOrder): 'Paid' | 'Partial' | 'Unpaid' => {
  const balance = Number(order.balance_due);
  if (order.balance_due != null && order.balance_due !== '' && Number.isFinite(balance)) {
    if (balance <= 0) return 'Paid';
    const total = Number(order.total_amount);
    if (Number.isFinite(total) && balance < total) return 'Partial';
    return getNumber(order.paid_amount) > 0 ? 'Partial' : 'Unpaid';
  }
  if (order.payment_status === 'Paid') return 'Paid';
  if (order.payment_status === 'Partial' || getNumber(order.advance_amount) > 0) return 'Partial';
  return 'Unpaid';
};

type Props = {
  onBack: () => void;
  onAddOrder: () => void;
  onEditOrder: (order: TakeOrder) => void;
  refreshKey?: number;
};

function TakeOrders({ onBack, onAddOrder, onEditOrder, refreshKey = 0 }: Props) {
  const [orders, setOrders] = useState<TakeOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [paymentFilter, setPaymentFilter] = useState('All payments');
  const [filterTarget, setFilterTarget] = useState<'status' | 'payment' | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | number | null>(null);
  const [statusOrderId, setStatusOrderId] = useState<string | number | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | number | null>(null);

  const loadOrders = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await api.get<unknown>('/tack-orders');
      if (!Array.isArray(response.data)) {
        throw new TypeError('The server returned an invalid take-orders list.');
      }
      setOrders(response.data.map(parseOrder));
    } catch (loadError) {
      console.error('Failed to load take orders:', loadError);
      setOrders([]);
      setError(getErrorMessage(loadError, 'Could not load take orders.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders, refreshKey]);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter(order => {
      const status = getOrderStatus(order);
      if (statusFilter !== 'All statuses' && status !== statusFilter) return false;
      if (paymentFilter !== 'All payments' && getPaymentStatus(order) !== paymentFilter) return false;
      if (!query) return true;
      const itemNames = order.items.map(item => item.product_name || '');
      return [
        order.order_no,
        order.customer.name,
        order.customer.phone,
        order.customer.city,
        order.customer.district,
        order.customer.state,
        ...itemNames,
      ].some(value => String(value || '').toLowerCase().includes(query));
    });
  }, [orders, paymentFilter, search, statusFilter]);

  const totalDue = filteredOrders.reduce((total, order) => total + Math.max(0, getNumber(order.balance_due)), 0);
  const readyForBilling = filteredOrders.filter(order => getOrderStatus(order) === 'Ready').length;
  const pendingOrders = filteredOrders.filter(order =>
    ['Order Placed', 'Confirmed'].includes(getOrderStatus(order)),
  ).length;
  const selectedOrder = orders.find(order => String(order.id) === String(selectedOrderId)) || null;

  const updateOrderStatus = async (orderId: string | number, orderStatus: string) => {
    setUpdatingOrderId(orderId);
    setStatusOrderId(null);
    try {
      const response = await api.patch<{ order_status: string }>(
        `/tack-orders/${orderId}/status`,
        { order_status: orderStatus },
      );
      setOrders(current => current.map(order =>
        order.id === orderId ? { ...order, order_status: response.data.order_status } : order,
      ));
      Alert.alert('Status updated', `Order status changed to ${response.data.order_status}.`);
    } catch (updateError) {
      console.error('Failed to update take order status:', updateError);
      Alert.alert('Update failed', getErrorMessage(updateError, 'Could not update order status.'));
    } finally {
      setUpdatingOrderId(null);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-[#00382E] bg-primary px-4 py-3">
        <View className="flex-row items-center">
          <Pressable
            onPress={() => selectedOrder ? setSelectedOrderId(null) : onBack()}
            className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
            accessibilityRole="button"
            accessibilityLabel={selectedOrder ? 'Back to all take orders' : 'Back to More'}
          >
            <Text className="text-xl font-bold text-white">‹</Text>
          </Pressable>
          <View>
            <Text className="text-base font-extrabold text-white">
              {selectedOrder ? 'Take order details' : 'Take Orders'}
            </Text>
            <Text className="text-[10px] text-emerald-200">
              {selectedOrder ? selectedOrder.order_no || `#${selectedOrder.id}` : 'Manage pre-orders and billing progress'}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-24 pt-4"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadOrders(true)}
            tintColor="#004D40"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {selectedOrder ? (
          <TakeOrderDetails
            order={selectedOrder}
            canEdit={['Order Placed', 'Confirmed', 'Ready'].includes(getOrderStatus(selectedOrder))}
            updating={updatingOrderId === selectedOrder.id}
            onEdit={() => onEditOrder(selectedOrder)}
            onChangeStatus={() => setStatusOrderId(selectedOrder.id)}
          />
        ) : (
          <>
        <View className="mb-1 flex-row flex-wrap justify-between">
          <AdminStatCard label="Total orders" value={loading ? '—' : filteredOrders.length} icon="list" tone="green" />
          <AdminStatCard label="Awaiting" value={loading ? '—' : pendingOrders} icon="clock" tone="blue" />
          <AdminStatCard label="Ready for billing" value={loading ? '—' : readyForBilling} icon="check" tone="purple" />
          <AdminStatCard label="Outstanding" value={loading ? '—' : formatCurrency(totalDue)} icon="fund" tone="wine" />
        </View>
        <View className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search order, customer, phone or product"
            placeholderTextColor="#94A3B8"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-800"
            accessibilityLabel="Search take orders"
          />
          <View className="mt-2 flex-row gap-2">
            <FilterButton label={statusFilter} onPress={() => setFilterTarget('status')} />
            <FilterButton label={paymentFilter} onPress={() => setFilterTarget('payment')} />
          </View>
        </View>

        {error ? (
          <View className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
            <Text className="text-sm font-bold text-rose-800">{error}</Text>
            <Pressable onPress={() => loadOrders()} className="mt-3 self-start rounded-lg bg-primary px-4 py-2">
              <Text className="text-xs font-bold text-white">Try Again</Text>
            </Pressable>
          </View>
        ) : loading ? (
          <View className="gap-3">
            {[0, 1, 2].map(item => (
              <View key={item} className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <AdminSkeleton className="h-4 w-2/3 rounded" />
                <AdminSkeleton className="h-3 w-1/2 rounded" />
                <AdminSkeleton className="h-16 w-full rounded-xl" />
              </View>
            ))}
          </View>
        ) : filteredOrders.length === 0 ? (
          <View className="items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12">
            <Text className="text-lg font-extrabold text-slate-800">
              {orders.length ? 'No orders match your filters' : 'No take orders yet'}
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500">
              {orders.length ? 'Try another search or filter.' : 'Tap the + button to create your first order.'}
            </Text>
          </View>
        ) : (
          filteredOrders.map(order => {
            const status = getOrderStatus(order);
            const paymentStatus = getPaymentStatus(order);
            const itemCount = order.items.reduce((count, item) => count + getNumber(item.quantity), 0);
            const canEdit = ['Order Placed', 'Confirmed', 'Ready'].includes(status);
            const statusTone = status === 'Completed'
              ? { container: 'border-emerald-200 bg-emerald-50', text: 'text-emerald-800' }
              : status === 'Ready'
                ? { container: 'border-violet-200 bg-violet-50', text: 'text-violet-800' }
                : status === 'Confirmed'
                  ? { container: 'border-sky-200 bg-sky-50', text: 'text-sky-800' }
                  : { container: 'border-amber-200 bg-amber-50', text: 'text-amber-800' };
            const paymentTone = paymentStatus === 'Paid'
              ? { container: 'border-emerald-200 bg-emerald-50', text: 'text-emerald-800' }
              : paymentStatus === 'Partial'
                ? { container: 'border-orange-200 bg-orange-50', text: 'text-orange-800' }
                : { container: 'border-rose-200 bg-rose-50', text: 'text-rose-800' };
            return (
              <View key={order.id} className="relative overflow-hidden rounded-3xl border border-[#E8D39D] bg-white shadow-md">
                <View className="absolute bottom-4 left-0 top-4 w-1 rounded-r-full bg-primary" />
                <View className="gap-3 bg-[#FFFDF8] p-4 pl-5">
                  <View className="flex-row items-center gap-3">
                    <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary shadow-sm">
                      <Text className="text-[10px] font-black tracking-wide text-accent-light">TO</Text>
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="text-[9px] font-extrabold uppercase tracking-[1.5px] text-amber-700">Take order</Text>
                      <Text className="mt-0.5 text-sm font-black text-slate-900" numberOfLines={1}>
                        {order.order_no || `#${order.id}`}
                      </Text>
                    </View>
                    <View className="items-end rounded-xl border border-amber-100 bg-white px-3 py-2">
                      <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Order total</Text>
                      <Text className="mt-0.5 text-sm font-black text-primary">{formatCurrency(order.total_amount)}</Text>
                    </View>
                  </View>

                  <View className="rounded-2xl border border-amber-100/80 bg-white p-3">
                    <Text className="text-sm font-extrabold text-slate-900">{order.customer.name || 'Customer'}</Text>
                    <Text className="mt-1 text-xs text-slate-600">{order.customer.phone || 'No phone number'}</Text>
                    <View className="mt-3 flex-row flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
                      <Text className="text-[10px] font-medium text-slate-500">{formatDate(order.created_at)}</Text>
                      <View className="h-1 w-1 rounded-full bg-amber-400" />
                      <Text className="text-[10px] font-semibold text-slate-500">
                        {itemCount} item{itemCount === 1 ? '' : 's'}
                      </Text>
                      <Text className="ml-auto text-[10px] font-semibold text-slate-500">
                        Due {formatCurrency(order.balance_due)}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row flex-wrap items-center gap-2">
                    <Pressable
                      onPress={() => setStatusOrderId(order.id)}
                      disabled={!canEdit || updatingOrderId === order.id}
                      className={`min-h-8 flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 disabled:opacity-60 ${statusTone.container}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Change status for ${order.order_no || 'take order'}`}
                    >
                      {updatingOrderId === order.id ? <ActivityIndicator size="small" color="#047857" /> : null}
                      <Text className={`text-[10px] font-extrabold ${statusTone.text}`}>{status}</Text>
                      {canEdit ? <Text className="text-[10px] text-slate-500">⌄</Text> : null}
                    </Pressable>
                    <View className={`min-h-8 justify-center rounded-full border px-3 py-1.5 ${paymentTone.container}`}>
                      <Text className={`text-[10px] font-extrabold ${paymentTone.text}`}>{paymentStatus}</Text>
                    </View>
                  </View>
                </View>

                <View className="flex-row items-center justify-end gap-2 border-t border-amber-100 bg-white px-4 py-3">
                    <Pressable
                      onPress={() => setSelectedOrderId(order.id)}
                      className="min-h-9 flex-row items-center justify-center rounded-xl border border-primary/20 bg-emerald-50 px-4 py-2"
                      accessibilityRole="button"
                      accessibilityLabel={`View details for ${order.order_no || `order ${order.id}`}`}
                    >
                      <Text className="text-[10px] font-extrabold text-primary">View details</Text>
                    </Pressable>
                    {canEdit ? (
                      <Pressable
                        onPress={() => onEditOrder(order)}
                        className="min-h-9 flex-row items-center justify-center rounded-xl bg-primary px-4 py-2"
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${order.order_no || 'take order'}`}
                      >
                        <Text className="text-[10px] font-extrabold text-white">Edit</Text>
                      </Pressable>
                    ) : null}
                </View>
              </View>
            );
          })
        )}
          </>
        )}
      </ScrollView>

      {!selectedOrder ? (
        <View className="absolute bottom-5 right-5 z-20">
          <PulseFab accessibilityLabel="Create take order" onPress={onAddOrder} />
        </View>
      ) : null}

      <Modal
        transparent
        visible={filterTarget !== null}
        animationType="fade"
        onRequestClose={() => setFilterTarget(null)}
      >
        <Pressable className="flex-1 justify-end bg-slate-950/40" onPress={() => setFilterTarget(null)}>
          <View className="rounded-t-3xl bg-white px-4 pb-8 pt-5">
            <Text className="mb-3 text-base font-extrabold text-slate-900">
              {filterTarget === 'status' ? 'Filter by order status' : 'Filter by payment status'}
            </Text>
            {(filterTarget === 'status' ? STATUS_FILTERS : PAYMENT_FILTERS).map(option => {
              const selected = filterTarget === 'status' ? statusFilter === option : paymentFilter === option;
              return (
                <Pressable
                  key={option}
                  onPress={() => {
                    if (filterTarget === 'status') setStatusFilter(option);
                    else setPaymentFilter(option);
                    setFilterTarget(null);
                  }}
                  className={`mb-2 rounded-xl border px-4 py-3 ${selected ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'}`}
                >
                  <Text className={`text-sm font-bold ${selected ? 'text-emerald-800' : 'text-slate-700'}`}>{option}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      <Modal
        transparent
        visible={statusOrderId !== null}
        animationType="fade"
        onRequestClose={() => setStatusOrderId(null)}
      >
        <Pressable className="flex-1 justify-end bg-slate-950/40" onPress={() => setStatusOrderId(null)}>
          <View className="rounded-t-3xl bg-white px-4 pb-8 pt-5">
            <Text className="mb-3 text-base font-extrabold text-slate-900">Update order status</Text>
            {ORDER_STATUSES.map(status => (
              <Pressable
                key={status}
                onPress={() => {
                  if (statusOrderId !== null) updateOrderStatus(statusOrderId, status);
                }}
                className="mb-2 rounded-xl border border-slate-200 px-4 py-3"
              >
                <Text className="text-sm font-bold text-slate-700">{status}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function TakeOrderDetails({
  order,
  canEdit,
  updating,
  onEdit,
  onChangeStatus,
}: {
  order: TakeOrder;
  canEdit: boolean;
  updating: boolean;
  onEdit: () => void;
  onChangeStatus: () => void;
}) {
  const status = getOrderStatus(order);
  const paymentStatus = getPaymentStatus(order);
  const paidToDate = order.paid_amount ?? order.advance_amount;
  const totalAmount = getNumber(order.total_amount);
  const balanceDue = order.balance_due == null || order.balance_due === ''
    ? Math.max(0, totalAmount - getNumber(paidToDate))
    : order.balance_due;
  const discountPercent = order.discount_percentage ?? order.discount_percent;
  const discountLabel = discountPercent == null || discountPercent === ''
    ? 'Discount'
    : `Discount (${String(discountPercent)}%)`;
  const address = [
    order.customer.address,
    order.customer.city,
    order.customer.district,
    order.customer.state,
    order.customer.pincode,
  ].filter(Boolean).join(', ');

  return (
    <View className="gap-4">
      <View className="relative overflow-hidden rounded-[26px] border border-[#0D5A49] bg-primary p-4 shadow-lg">
        <View className="absolute -right-7 -top-8 h-32 w-32 rounded-full bg-white/5" pointerEvents="none" />
        <View className="absolute -bottom-12 right-20 h-28 w-28 rounded-full bg-accent opacity-10" pointerEvents="none" />
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1">
            <View className="mb-2 flex-row items-center">
              <View className="mr-2 h-1 w-6 rounded-full bg-accent" />
              <Text className="text-[9px] font-extrabold uppercase tracking-[2px] text-accent-light">Order overview</Text>
            </View>
            <Text className="text-xl font-black text-white" numberOfLines={1}>
              {order.order_no || `#${order.id}`}
            </Text>
            <View className="mt-2 flex-row items-center">
              <DetailIcon name="calendar" size={13} color="#D9EDE4" />
              <Text className="ml-1.5 flex-1 text-[10px] font-medium text-emerald-100">
                {formatDate(order.created_at)}
              </Text>
            </View>
          </View>
          <View className="items-end rounded-2xl border border-white/15 bg-white/10 px-3 py-2.5">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-emerald-100">Order total</Text>
            <Text className="mt-1 text-base font-black text-accent-light">{formatCurrency(order.total_amount)}</Text>
          </View>
        </View>

        <View className="mt-4 flex-row gap-2">
          <View className="flex-1 rounded-2xl border border-white/15 bg-white/10 p-3">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-emerald-100">Order status</Text>
            <Pressable
              onPress={onChangeStatus}
              disabled={!canEdit || updating}
              className="mt-1 min-h-8 flex-row items-center gap-1.5 disabled:opacity-60"
              accessibilityRole="button"
              accessibilityLabel={`Change status for ${order.order_no || 'take order'}`}
            >
              {updating ? <ActivityIndicator size="small" color="#F6D878" /> : null}
              <Text className="flex-1 text-xs font-extrabold text-white" numberOfLines={1}>{status}</Text>
              {canEdit ? <DetailIcon name="chevron" size={14} color="#F6D878" /> : null}
            </Pressable>
          </View>
          <View className="flex-1 rounded-2xl border border-white/15 bg-white/10 p-3">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-emerald-100">Payment status</Text>
            <Text className={`mt-1 text-xs font-extrabold ${
              paymentStatus === 'Paid' ? 'text-emerald-200' : paymentStatus === 'Partial' ? 'text-accent-light' : 'text-rose-200'
            }`}>
              {paymentStatus}
            </Text>
          </View>
        </View>
        {canEdit ? (
          <Pressable
            onPress={onEdit}
            className="mt-3 self-start flex-row items-center rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 active:bg-white/15"
            accessibilityRole="button"
            accessibilityLabel={`Edit ${order.order_no || 'take order'}`}
          >
            <DetailIcon name="edit" size={15} color="#F6D878" />
            <Text className="ml-1.5 text-[10px] font-extrabold text-white">Edit order</Text>
          </Pressable>
        ) : null}
      </View>

      <DetailSection
        title="Customer information"
        subtitle="Customer & delivery"
        icon="customer"
      >
        <View className="flex-row items-center rounded-2xl border border-emerald-100 bg-[#F3F8F1] p-3">
          <View className="mr-3 h-12 w-12 items-center justify-center rounded-full border border-[#D5E8CF] bg-white">
            <Text className="text-lg font-black text-primary">
              {(order.customer.name || 'C').trim().slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-extrabold text-[#064A36]" numberOfLines={1}>
              {order.customer.name || 'Customer'}
            </Text>
            <View className="mt-1 flex-row items-center">
              <DetailIcon name="phone" size={13} color="#315C50" />
              <Text className="ml-1.5 text-xs font-medium text-slate-600">{order.customer.phone || 'Phone not provided'}</Text>
            </View>
          </View>
        </View>
        <DetailField label="Email" value={order.customer.email || '—'} />
        <DetailField label="Address" value={address || '—'} />
      </DetailSection>

      <DetailSection
        title={`Products (${order.items.length})`}
        subtitle="Items in this order"
        icon="products"
      >
        {order.items.length ? order.items.map((item, index) => {
          const quantity = getNumber(item.quantity);
          const unitPrice = item.price ?? (quantity > 0 ? getNumber(item.total_price) / quantity : 0);
          const lineTotal = item.total_price ?? getNumber(unitPrice) * quantity;
          const weight = item.net_gold_weight ?? item.gross_weight ?? item.weight;
          const options = [
            item.category,
            item.metal_type,
            item.purity,
            item.variant_color,
            item.variant_size,
            weight == null || weight === '' ? undefined : `${String(weight)} g`,
          ]
            .flatMap(value => typeof value === 'string' && value.trim() ? [value.trim()] : []);
          const imageUrl = getProductImageUrl(item);

          return (
            <View
              key={`${item.product_id || 'item'}-${index}`}
              className="rounded-2xl border border-[#EEE8D9] bg-white p-3 shadow-xs"
            >
              <View className="flex-row gap-3">
                <View className="h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-2xl border border-amber-100 bg-amber-50">
                  {imageUrl ? (
                    <Image
                      source={{ uri: imageUrl }}
                      className="h-full w-full"
                      resizeMode="cover"
                      accessibilityLabel={`${item.product_name || 'Product'} image`}
                    />
                  ) : (
                    <Text className="text-2xl font-black text-amber-800">
                      {(item.product_name || 'P').slice(0, 1)}
                    </Text>
                  )}
                </View>
                <View className="min-w-0 flex-1 justify-center">
                  <Text className="text-sm font-extrabold text-slate-900" numberOfLines={2}>
                    {item.product_name || 'Product'}
                  </Text>
                  {item.product_id != null ? (
                    <Text className="mt-0.5 text-[10px] font-medium text-slate-400">Product ID: {item.product_id}</Text>
                  ) : null}
                  {options.length ? (
                    <View className="mt-2 flex-row flex-wrap gap-1.5">
                      {options.map(option => (
                        <View key={option} className="rounded-full border border-amber-100 bg-amber-50 px-2 py-1">
                          <Text className="text-[9px] font-semibold text-amber-900">{option}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
              <View className="mt-3 flex-row items-end justify-between border-t border-slate-100 pt-2.5">
                <View>
                  <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Quantity · Unit price</Text>
                  <Text className="mt-0.5 text-[11px] font-semibold text-slate-700">
                    {quantity} × {formatCurrency(unitPrice)}
                  </Text>
                </View>
                <View className="items-end">
                  <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Line total</Text>
                  <Text className="mt-0.5 text-sm font-black text-primary">{formatCurrency(lineTotal)}</Text>
                </View>
              </View>
            </View>
          );
        }) : (
          <Text className="text-xs text-slate-500">No products were recorded for this order.</Text>
        )}
      </DetailSection>

      <DetailSection
        title="Order summary"
        subtitle="Payment breakdown"
        icon="summary"
      >
        <MoneyRow label="Subtotal" value={order.sub_total ?? order.total_amount} />
        <MoneyRow label="GST" value={order.gst_amount} />
        <MoneyRow label={discountLabel} value={order.discount_amount} negative />
        <MoneyRow label="Advance received" value={order.advance_amount} />
        <MoneyRow label="Paid to date" value={paidToDate} />
        <View className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5">
          <MoneyRow label="Balance due" value={balanceDue} emphasized />
        </View>
        <View className="mt-1 flex-row items-center justify-between rounded-2xl bg-primary px-4 py-3.5">
          <View>
            <Text className="text-[9px] font-extrabold uppercase tracking-[1.5px] text-emerald-100">Order total</Text>
            <Text className="mt-0.5 text-[10px] font-medium text-emerald-100">Including applicable charges</Text>
          </View>
          <Text className="text-lg font-black text-accent-light">{formatCurrency(order.total_amount)}</Text>
        </View>
      </DetailSection>

      <DetailSection
        title="Order reference"
        subtitle="Order record"
        icon="reference"
      >
        <DetailField label="Order ID" value={order.order_no || String(order.id)} />
        <DetailField label="Created" value={formatDate(order.created_at)} />
        <DetailField label="GST" value={getNumber(order.gst_amount) > 0 ? 'Applied' : 'Not applied'} />
      </DetailSection>
    </View>
  );
}

function DetailSection({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string;
  subtitle: string;
  icon: DetailIconName;
  children: ReactNode;
}) {
  return (
    <View className="gap-3 rounded-[24px] border border-[#E8D39D] bg-[#FFFDF8] p-4 shadow-sm">
      <View className="flex-row items-center">
        <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-[#DCECD7] bg-[#EAF5E8]">
          <DetailIcon name={icon} />
        </View>
        <View className="flex-1">
          <Text className="text-sm font-extrabold text-[#064A36]">{title}</Text>
          <Text className="mt-0.5 text-[9px] font-bold uppercase tracking-[1.2px] text-slate-400">{subtitle}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

function DetailIcon({
  name,
  size = 19,
  color = '#064A36',
}: {
  name: DetailIconName;
  size?: number;
  color?: string;
}) {
  const paths: Record<DetailIconName, string[]> = {
    calendar: ['M8 2v4', 'M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z'],
    chevron: ['m6 9 6 6 6-6'],
    customer: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
    edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z'],
    phone: ['M3 5a2 2 0 0 1 2-2h3l2 5-2 1a16 16 0 0 0 7 7l1-2 5 2v3a2 2 0 0 1-2 2A19 19 0 0 1 3 5Z'],
    products: ['m21 8-9 5-9-5', 'm3 8 9-5 9 5v10l-9 5-9-5V8Z', 'M12 13v10'],
    reference: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h8'],
    summary: ['M3 7h18v13H3z', 'M3 10h18', 'M7 15h4', 'M7 4h10'],
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {paths[name].map(path => (
        <Path
          key={path}
          d={path}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-4 rounded-xl border border-slate-100 bg-white px-3 py-2.5">
      <Text className="w-20 text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</Text>
      <Text className="flex-1 text-right text-xs font-semibold leading-5 text-slate-800">{value}</Text>
    </View>
  );
}

function FilterButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="flex-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <Text className="mr-2 flex-1 text-xs font-semibold text-slate-600" numberOfLines={1}>{label}</Text>
      <Text className="text-slate-400">⌄</Text>
    </Pressable>
  );
}

function MoneyRow({
  label,
  value,
  negative = false,
  emphasized = false,
}: {
  label: string;
  value: unknown;
  negative?: boolean;
  emphasized?: boolean;
}) {
  const amount = formatCurrency(value);
  return (
    <View className="flex-row justify-between py-1">
      <Text className={`text-[10px] ${emphasized ? 'font-extrabold text-slate-800' : 'text-slate-500'}`}>{label}</Text>
      <Text className={`text-[10px] ${emphasized ? 'font-black text-emerald-800' : 'font-semibold text-slate-700'}`}>
        {negative ? `−${amount}` : amount}
      </Text>
    </View>
  );
}

export default TakeOrders;
