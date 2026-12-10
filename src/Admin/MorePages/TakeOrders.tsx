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
import { Alert } from '../../Components/AppAlert';
import api from '../../api';
import { getProductImageUrl } from '../../utils/productImage';
import AdminSkeleton from '../Components/AdminSkeleton';

type RecordValue = Record<string, unknown>;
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
        {!selectedOrder ? (
          <Pressable
            onPress={onAddOrder}
            className="rounded-xl bg-white px-3 py-2.5"
            accessibilityRole="button"
            accessibilityLabel="Create take order"
          >
            <Text className="text-xs font-extrabold text-primary">+ New Order</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-8 pt-4"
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
        <View className="flex-row gap-2">
          <SummaryCard label="Total" value={loading ? '—' : String(filteredOrders.length)} tint="emerald" />
          <SummaryCard label="Awaiting" value={loading ? '—' : String(pendingOrders)} tint="amber" />
          <SummaryCard label="Ready" value={loading ? '—' : String(readyForBilling)} tint="sky" />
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
          {filteredOrders.length > 0 ? (
            <Text className="mt-2 text-[10px] font-semibold text-slate-500">
              Outstanding across results: {formatCurrency(totalDue)}
            </Text>
          ) : null}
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
              {orders.length ? 'Try another search or filter.' : 'Create a take order and it will appear here.'}
            </Text>
            {!orders.length ? (
              <Pressable onPress={onAddOrder} className="mt-4 rounded-xl bg-primary px-4 py-3">
                <Text className="text-xs font-bold text-white">Create Take Order</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          filteredOrders.map(order => {
            const status = getOrderStatus(order);
            const paymentStatus = getPaymentStatus(order);
            const itemCount = order.items.reduce((count, item) => count + getNumber(item.quantity), 0);
            const canEdit = ['Order Placed', 'Confirmed', 'Ready'].includes(status);
            return (
              <View key={order.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <View className="border-b border-amber-100 bg-gradient-to-r from-amber-50 to-white p-4">
                  <View className="flex-row items-start justify-between gap-2">
                    <View className="flex-1">
                      <Text className="text-[9px] font-bold uppercase tracking-wider text-amber-700">Take order</Text>
                      <Text className="mt-0.5 text-base font-black text-slate-900">{order.order_no || `#${order.id}`}</Text>
                    </View>
                    <View className="items-end">
                      <Text className="text-xs font-extrabold text-slate-900">{formatCurrency(order.total_amount)}</Text>
                      <Text className={`mt-1 text-[10px] font-bold ${paymentStatus === 'Paid' ? 'text-emerald-700' : paymentStatus === 'Partial' ? 'text-amber-700' : 'text-rose-700'}`}>
                        {paymentStatus} · Due {formatCurrency(order.balance_due)}
                      </Text>
                    </View>
                  </View>
                  <Text className="mt-3 text-sm font-bold text-slate-800">{order.customer.name || 'Customer'}</Text>
                  <Text className="mt-0.5 text-xs text-slate-500">
                    {order.customer.phone || 'No phone'} · {itemCount} item{itemCount === 1 ? '' : 's'}
                  </Text>
                  <Text className="mt-1 text-[10px] text-slate-500">{formatDate(order.created_at)}</Text>
                  <View className="mt-3 flex-row flex-wrap items-center gap-2">
                    <Pressable
                      onPress={() => setStatusOrderId(order.id)}
                      disabled={!canEdit || updatingOrderId === order.id}
                      className="min-h-9 flex-row items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 disabled:opacity-60"
                      accessibilityRole="button"
                      accessibilityLabel={`Change status for ${order.order_no || 'take order'}`}
                    >
                      {updatingOrderId === order.id ? <ActivityIndicator size="small" color="#047857" /> : null}
                      <Text className="text-[10px] font-extrabold text-emerald-800">{status}</Text>
                      {canEdit ? <Text className="text-[10px] text-emerald-700">⌄</Text> : null}
                    </Pressable>
                    <Pressable
                      onPress={() => setSelectedOrderId(order.id)}
                      className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-2"
                      accessibilityRole="button"
                      accessibilityLabel={`View details for ${order.order_no || `order ${order.id}`}`}
                    >
                      <Text className="text-[10px] font-bold text-slate-700">Details</Text>
                    </Pressable>
                    {canEdit ? (
                      <Pressable
                        onPress={() => onEditOrder(order)}
                        className="min-h-9 rounded-lg bg-primary px-3 py-2"
                        accessibilityRole="button"
                      >
                        <Text className="text-[10px] font-bold text-white">Edit</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })
        )}
          </>
        )}
      </ScrollView>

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
      <View className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4">
        <Text className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">Take order details</Text>
        <Text className="mt-1 text-xl font-black text-slate-900">{order.order_no || `#${order.id}`}</Text>
        <Text className="mt-1 text-xs text-slate-500">{formatDate(order.created_at)}</Text>
        <View className="mt-4 flex-row gap-2">
          <View className="flex-1 rounded-xl border border-emerald-100 bg-emerald-50 p-3">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-emerald-700">Order status</Text>
            <Pressable
              onPress={onChangeStatus}
              disabled={!canEdit || updating}
              className="mt-1 min-h-8 flex-row items-center gap-1.5 disabled:opacity-60"
              accessibilityRole="button"
              accessibilityLabel={`Change status for ${order.order_no || 'take order'}`}
            >
              {updating ? <ActivityIndicator size="small" color="#047857" /> : null}
              <Text className="text-xs font-extrabold text-emerald-800">{status}</Text>
              {canEdit ? <Text className="text-[10px] text-emerald-700">⌄</Text> : null}
            </Pressable>
          </View>
          <View className={`flex-1 rounded-xl border p-3 ${
            paymentStatus === 'Paid'
              ? 'border-emerald-200 bg-emerald-50'
              : paymentStatus === 'Partial'
                ? 'border-amber-100 bg-amber-50'
                : 'border-rose-100 bg-rose-50'
          }`}>
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Payment status</Text>
            <Text className={`text-[10px] font-extrabold ${
              paymentStatus === 'Paid'
                ? 'text-emerald-800'
                : paymentStatus === 'Partial'
                  ? 'text-amber-800'
                  : 'text-rose-800'
            }`}>
              {paymentStatus}
            </Text>
          </View>
        </View>
        {canEdit ? (
          <Pressable
            onPress={onEdit}
            className="mt-3 self-start rounded-lg bg-primary px-3 py-2.5"
            accessibilityRole="button"
            accessibilityLabel={`Edit ${order.order_no || 'take order'}`}
          >
            <Text className="text-[10px] font-bold text-white">Edit order</Text>
          </Pressable>
        ) : null}
      </View>

      <DetailSection title="Customer information">
        <DetailField label="Name" value={order.customer.name || 'Customer'} />
        <DetailField label="Phone" value={order.customer.phone || '—'} />
        <DetailField label="Email" value={order.customer.email || '—'} />
        <DetailField label="Address" value={address || '—'} />
      </DetailSection>

      <DetailSection title={`Products (${order.items.length})`}>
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
            .filter(value => typeof value === 'string' && value.trim())
            .join(' · ');
          const imageUrl = getProductImageUrl(item);

          return (
            <View
              key={`${item.product_id || 'item'}-${index}`}
              className="flex-row gap-3 border-b border-slate-100 py-3 last:border-b-0"
            >
              <View className="h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-amber-100 bg-amber-50">
                {imageUrl ? (
                  <Image
                    source={{ uri: imageUrl }}
                    className="h-full w-full"
                    resizeMode="cover"
                    accessibilityLabel={`${item.product_name || 'Product'} image`}
                  />
                ) : (
                  <Text className="text-xl font-black text-amber-800">
                    {(item.product_name || 'P').slice(0, 1)}
                  </Text>
                )}
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-xs font-extrabold text-slate-800">{item.product_name || 'Product'}</Text>
                {item.product_id != null ? (
                  <Text className="mt-0.5 text-[10px] text-slate-400">Product ID: {item.product_id}</Text>
                ) : null}
                {options ? (
                  <Text className="mt-1 text-[10px] leading-4 text-slate-500">{options}</Text>
                ) : null}
                <Text className="mt-1 text-[10px] text-slate-500">
                  Qty {quantity} · Unit {formatCurrency(unitPrice)}
                </Text>
                <Text className="mt-1 text-xs font-extrabold text-slate-900">{formatCurrency(lineTotal)}</Text>
              </View>
            </View>
          );
        }) : (
          <Text className="text-xs text-slate-500">No products were recorded for this order.</Text>
        )}
      </DetailSection>

      <DetailSection title="Order summary">
        <MoneyRow label="Subtotal" value={order.sub_total ?? order.total_amount} />
        <MoneyRow label="GST" value={order.gst_amount} />
        <MoneyRow label={discountLabel} value={order.discount_amount} negative />
        <MoneyRow label="Advance received" value={order.advance_amount} />
        <MoneyRow label="Paid to date" value={paidToDate} />
        <MoneyRow label="Balance due" value={balanceDue} />
        <View className="mt-2 border-t border-emerald-100 pt-3">
          <MoneyRow label="Order total" value={order.total_amount} emphasized />
        </View>
      </DetailSection>

      <DetailSection title="Order reference">
        <DetailField label="Order ID" value={order.order_no || String(order.id)} />
        <DetailField label="Created" value={formatDate(order.created_at)} />
        <DetailField label="GST" value={getNumber(order.gst_amount) > 0 ? 'Applied' : 'Not applied'} />
      </DetailSection>
    </View>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <Text className="mb-1 text-sm font-extrabold text-slate-900">{title}</Text>
      {children}
    </View>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-4 border-t border-slate-100 py-2 first:border-t-0">
      <Text className="w-20 text-xs text-slate-500">{label}</Text>
      <Text className="flex-1 text-right text-xs font-semibold text-slate-800">{value}</Text>
    </View>
  );
}

function SummaryCard({ label, value, tint }: { label: string; value: string; tint: 'emerald' | 'amber' | 'sky' }) {
  const style = {
    emerald: 'border-emerald-100 bg-emerald-50 text-emerald-800',
    amber: 'border-amber-100 bg-amber-50 text-amber-800',
    sky: 'border-sky-100 bg-sky-50 text-sky-800',
  }[tint];
  return (
    <View className={`flex-1 rounded-xl border p-3 ${style}`}>
      <Text className="text-[9px] font-extrabold uppercase">{label}</Text>
      <Text className="mt-1 text-xl font-black">{value}</Text>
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
