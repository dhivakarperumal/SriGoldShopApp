import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Alert } from '../../Components/AppAlert';
import api from '../../api';
import { getProductImageUrl } from '../../utils/productImage';
import AdminSkeleton from '../Components/AdminSkeleton';
import type { TakeOrder } from './TakeOrders';

type RecordValue = Record<string, unknown>;
type Product = RecordValue & {
  id: string | number;
  name?: string;
  product_code?: string;
  status?: string;
  category?: string;
  metal_type?: string;
  purity?: string;
  variants?: unknown;
  net_gold_weight?: number | string;
  gross_weight?: number | string;
  final_selling_price?: number | string;
  offer_price?: number | string;
  mrp?: number | string;
};
type Customer = {
  id: string | number;
  full_name: string;
  mobile: string;
  email?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
};
type GoldRate = {
  metal_type: string;
  purity: string;
  rate_per_unit?: number | string;
  rate_per_gram?: number | string;
};
type CartItem = {
  id: string;
  product_id: number;
  name: string;
  image: string;
  price: number;
  total_price: number;
  quantity: number;
  variant_color: string;
  variant_size: string;
  net_gold_weight?: number | string;
};
type CustomerForm = {
  customer_id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  address: string;
};
type Step = 'products' | 'customer' | 'summary';

const EMPTY_CUSTOMER: CustomerForm = {
  customer_id: '',
  name: '',
  phone: '',
  email: '',
  city: '',
  district: '',
  state: '',
  pincode: '',
  address: '',
};
const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands',
  'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];
const PAGE_SIZE = 100;

const getNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const formatCurrency = (value: unknown): string =>
  `₹${getNumber(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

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

const parseArray = <T,>(value: unknown, label: string): T[] => {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      throw new TypeError(`The server returned invalid ${label}.`);
    }
  }
  if (!Array.isArray(parsed)) throw new TypeError(`The server returned invalid ${label}.`);
  return parsed as T[];
};

const normalizePurity = (value: string): string => {
  const normalized = value.trim().toLowerCase();
  const digits = normalized.match(/\d{3}/)?.[0];
  if (digits) return digits;
  const karat = normalized.match(/\d{2}k/)?.[0];
  return ({
    '24k': '999',
    '22k': '916',
    '20k': '833',
    '18k': '750',
    '14k': '585',
  } as Record<string, string>)[karat || ''] || normalized;
};

const findMatchingRate = (rates: GoldRate[], product: Product): GoldRate | undefined => {
  const metal = String(product.metal_type || 'Gold').trim().toLowerCase();
  const purity = normalizePurity(String(product.purity || ''));
  const matching = rates.find(rate =>
    rate.metal_type.trim().toLowerCase() === metal &&
    normalizePurity(rate.purity) === purity,
  );
  if (matching) return matching;
  if (metal === 'diamond' && /^\d{3}$/.test(purity)) {
    return rates.find(rate =>
      rate.metal_type.trim().toLowerCase() === 'gold' &&
      normalizePurity(rate.purity) === purity,
    );
  }
  if (metal === 'silver') {
    const silverRates = rates.filter(rate => rate.metal_type.trim().toLowerCase() === 'silver');
    if (silverRates.length === 1) return silverRates[0];
  }
  return undefined;
};

const getProductPrice = (
  product: Product,
  rates: GoldRate[],
  netWeight?: number | string,
): { price: number | null; error: string } => {
  const weight = Number(netWeight ?? product.net_gold_weight);
  if (!Number.isFinite(weight) || weight <= 0) {
    const savedPrice = Number(product.final_selling_price ?? product.offer_price ?? product.mrp);
    return Number.isFinite(savedPrice) && savedPrice >= 0
      ? { price: savedPrice, error: '' }
      : { price: null, error: 'This product has no valid selling price.' };
  }

  const matchedRate = findMatchingRate(rates, product);
  const rate = Number(matchedRate?.rate_per_unit ?? matchedRate?.rate_per_gram);
  if (!Number.isFinite(rate) || rate <= 0) {
    return {
      price: null,
      error: `No active rate matches ${product.metal_type || 'Gold'} ${product.purity || ''}.`,
    };
  }
  const grossWeight = Number(product.gross_weight);
  if (Number.isFinite(grossWeight) && grossWeight > 0 && weight > grossWeight) {
    return { price: null, error: 'Net weight cannot exceed product gross weight.' };
  }

  const making = getNumber(product.making_charge);
  const wastage = getNumber(product.wastage);
  const goldValue = roundMoney(weight * rate);
  const makingValue = String(product.making_charge_type).toLowerCase() === 'percentage'
    ? roundMoney(goldValue * making / 100)
    : making;
  const wastageWeight = String(product.wastage_type).toLowerCase() === 'percentage'
    ? weight * wastage / 100
    : wastage;
  const preTax = roundMoney(
    goldValue + makingValue + roundMoney(wastageWeight * rate) +
    getNumber(product.stone_charges) + getNumber(product.other_charges),
  );
  const gstRate = getNumber(product.gst_rate);
  const includesGst = Boolean(product.price_includes_gst);
  const tax = roundMoney(includesGst
    ? preTax * gstRate / (100 + gstRate)
    : preTax * gstRate / 100);
  const beforeDiscount = includesGst ? preTax : roundMoney(preTax + tax);
  const offerType = String(product.offer_type || (getNumber(product.offer) > 0 ? 'Percentage' : 'None'));
  const discount = offerType === 'Percentage'
    ? beforeDiscount * getNumber(product.offer) / 100
    : offerType === 'Fixed Amount'
      ? getNumber(product.fixed_discount_amount)
      : 0;
  if (!['Percentage', 'Fixed Amount', 'None'].includes(offerType)) {
    return { price: null, error: 'This product has an invalid offer type.' };
  }
  return {
    price: roundMoney(beforeDiscount - Math.min(discount, beforeDiscount)),
    error: '',
  };
};

const getInitialCart = (order?: TakeOrder | null): CartItem[] =>
  Array.isArray(order?.items) ? order.items.map((item, index) => {
    const color = String(item.variant_color || '');
    const size = String(item.variant_size || '');
    return {
      id: `${item.product_id}:${encodeURIComponent(color)}:${encodeURIComponent(size)}:${index}`,
      product_id: Number(item.product_id),
      name: String(item.product_name || 'Product'),
      image: String(item.image || ''),
      price: getNumber(item.price),
      total_price: getNumber(item.total_price),
      quantity: Math.max(1, getNumber(item.quantity)),
      variant_color: color,
      variant_size: size,
      net_gold_weight: item.net_gold_weight as number | string | undefined,
    };
  }) : [];

const getInitialCustomer = (order?: TakeOrder | null): CustomerForm => ({
  ...EMPTY_CUSTOMER,
  customer_id: order?.customer.customer_id ? String(order.customer.customer_id) : '',
  name: String(order?.customer.name || ''),
  phone: String(order?.customer.phone || ''),
  email: String(order?.customer.email || ''),
  city: String(order?.customer.city || ''),
  district: String(order?.customer.district || ''),
  state: String(order?.customer.state || ''),
  pincode: String(order?.customer.pincode || ''),
  address: String(order?.customer.address || ''),
});

type Props = {
  onBack: () => void;
  onCreated: () => void;
  initialOrder?: TakeOrder | null;
};

function TakeOrderCreate({ onBack, onCreated, initialOrder }: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rates, setRates] = useState<GoldRate[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState('');
  const [customersLoading, setCustomersLoading] = useState(true);
  const [ratesError, setRatesError] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>(() => getInitialCart(initialOrder));
  const [customer, setCustomer] = useState<CustomerForm>(() => getInitialCustomer(initialOrder));
  const [gstIncluded, setGstIncluded] = useState(Boolean(initialOrder?.gst_included));
  const [gstRate, setGstRate] = useState(String(initialOrder?.gst_rate ?? 0));
  const [discountType, setDiscountType] = useState<'Percent' | 'Fixed'>(
    initialOrder?.discount_type === 'Fixed' ? 'Fixed' : 'Percent',
  );
  const [discountValue, setDiscountValue] = useState(String(initialOrder?.discount_value ?? 0));
  const [advanceAmount, setAdvanceAmount] = useState(
    initialOrder ? String(initialOrder.advance_amount ?? 0) : '',
  );
  const [step, setStep] = useState<Step>('products');
  const [isSaving, setIsSaving] = useState(false);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showStatePicker, setShowStatePicker] = useState(false);
  const [stateSearch, setStateSearch] = useState('');

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    setProductsError('');
    try {
      const firstResponse = await api.get<unknown>('/products/mine', {
        params: { page: 1, limit: PAGE_SIZE },
      });
      if (typeof firstResponse.data !== 'object' || firstResponse.data === null || Array.isArray(firstResponse.data)) {
        throw new TypeError('The products response is invalid.');
      }
      const firstPage = firstResponse.data as RecordValue;
      const firstProducts = parseArray<Product>(firstPage.products, 'products list');
      const allProducts = [...firstProducts];
      const reportedPages = Math.floor(getNumber(
        (firstPage.pagination as RecordValue | undefined)?.totalPages,
      ));
      const totalPages = Math.max(1, reportedPages);
      for (let page = 2; page <= totalPages; page += 1) {
        const response = await api.get<unknown>('/products/mine', {
          params: { page, limit: PAGE_SIZE },
        });
        if (typeof response.data !== 'object' || response.data === null || Array.isArray(response.data)) {
          throw new TypeError(`The products response for page ${page} is invalid.`);
        }
        allProducts.push(...parseArray<Product>(
          (response.data as RecordValue).products,
          `products on page ${page}`,
        ));
      }
      if (reportedPages <= 1 && firstProducts.length === PAGE_SIZE) {
        const ids = new Set(allProducts.map(product => String(product.id)));
        for (let page = 2; page <= 100; page += 1) {
          const response = await api.get<unknown>('/products/mine', {
            params: { page, limit: PAGE_SIZE },
          });
          if (typeof response.data !== 'object' || response.data === null || Array.isArray(response.data)) {
            throw new TypeError(`The products response for page ${page} is invalid.`);
          }
          const pageProducts = parseArray<Product>(
            (response.data as RecordValue).products,
            `products on page ${page}`,
          );
          for (const product of pageProducts) {
            if (!ids.has(String(product.id))) {
              ids.add(String(product.id));
              allProducts.push(product);
            }
          }
          if (pageProducts.length < PAGE_SIZE) break;
        }
      }
      setProducts(allProducts);
    } catch (error) {
      console.error('Failed to load products for take order:', error);
      setProducts([]);
      setProductsError(getErrorMessage(error, 'Could not load products. Please try again.'));
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    let active = true;
    api.get<unknown>('/customers')
      .then(response => {
        if (!Array.isArray(response.data)) throw new TypeError('The customers response is invalid.');
        if (active) setCustomers(response.data as Customer[]);
      })
      .catch(error => {
        console.error('Failed to load registered customers for take order:', error);
        if (active) Alert.alert('Customer list unavailable', getErrorMessage(error, 'Could not load saved customers.'));
      })
      .finally(() => {
        if (active) setCustomersLoading(false);
      });

    api.get<unknown>('/gold-rates/current')
      .then(response => {
        if (
          typeof response.data !== 'object' ||
          response.data === null ||
          !('rates' in response.data) ||
          !Array.isArray(response.data.rates)
        ) {
          throw new TypeError('The current rate list is invalid.');
        }
        if (active) setRates(response.data.rates as GoldRate[]);
      })
      .catch(error => {
        console.error('Failed to load current rates for take order:', error);
        if (active) setRatesError(getErrorMessage(error, 'Current gold rates could not be loaded.'));
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter(product => !query || [
      product.id,
      product.product_code,
      product.name,
      product.category,
      product.metal_type,
      product.purity,
    ].some(value => String(value || '').toLowerCase().includes(query)));
  }, [products, search]);

  const productsById = useMemo(
    () => new Map(products.map(product => [String(product.id), product])),
    [products],
  );
  const pricedCart = useMemo(() => cart.map(item => {
    const product = productsById.get(String(item.product_id));
    if (!product) {
      return { ...item, netWeightError: '', canEditWeight: false };
    }
    const canEditWeight = Number(product.net_gold_weight) > 0;
    const weight = item.net_gold_weight ?? product.net_gold_weight;
    const weightText = String(weight ?? '').trim();
    const parsedWeight = Number(weightText);
    const validWeight = !canEditWeight || (
      weightText !== '' &&
      Number.isFinite(parsedWeight) &&
      parsedWeight > 0 &&
      parsedWeight <= 999999999.999 &&
      Math.abs(parsedWeight - Math.round(parsedWeight * 1000) / 1000) <= 0.0000001
    );
    const pricing = validWeight
      ? getProductPrice(product, rates, weight)
      : { price: null, error: 'Enter a positive weight with up to 3 decimal places.' };
    return {
      ...item,
      name: product.name || item.name,
      image: getProductImageUrl(product) || item.image,
      price: pricing.price ?? item.price,
      total_price: (pricing.price ?? item.price) * item.quantity,
      net_gold_weight: weight,
      canEditWeight,
      netWeightError: pricing.error,
    };
  }), [cart, productsById, rates]);

  const itemCount = pricedCart.reduce((total, item) => total + item.quantity, 0);
  const subTotal = roundMoney(pricedCart.reduce((total, item) => total + item.total_price, 0));
  const validGstRate = gstRate.trim() !== '' && Number.isFinite(Number(gstRate))
    && Number(gstRate) >= 0 && Number(gstRate) <= 100;
  const parsedDiscount = Number(discountValue);
  const validDiscount = discountValue.trim() === '' || (
    Number.isFinite(parsedDiscount) &&
    parsedDiscount >= 0 &&
    parsedDiscount <= 9999999999.99 &&
    (discountType !== 'Percent' || parsedDiscount <= 100)
  );
  const gstAmount = gstIncluded && validGstRate
    ? roundMoney(subTotal * Number(gstRate) / 100)
    : 0;
  const requestedDiscount = Math.max(0, getNumber(discountValue));
  const discount = roundMoney(Math.min(
    subTotal,
    discountType === 'Percent'
      ? subTotal * Math.min(requestedDiscount, 100) / 100
      : requestedDiscount,
  ));
  const total = Math.max(0, roundMoney(subTotal + gstAmount - discount));
  const parsedAdvance = Number(advanceAmount);
  const validAdvance = Boolean(initialOrder) || advanceAmount.trim() === '' || (
    Number.isFinite(parsedAdvance) && parsedAdvance >= 0 && parsedAdvance <= total
  );
  const advance = Math.min(total, Math.max(0, getNumber(advanceAmount)));
  const balanceDue = roundMoney(total - advance);
  const invalidWeight = pricedCart.some(item => item.netWeightError);

  const addProduct = (product: Product) => {
    const productId = Number(product.id);
    if (!Number.isSafeInteger(productId) || productId < 1 || product.status !== 'Active') {
      Alert.alert('Product unavailable', 'Only active products can be added to a take order.');
      return;
    }
    const initialPrice = getProductPrice(product, rates);
    if (initialPrice.price === null) {
      Alert.alert('Price unavailable', initialPrice.error || 'This product has no valid current price.');
      return;
    }
    const itemPrice = initialPrice.price;
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const firstVariant = variants[0];
    const variant = typeof firstVariant === 'object' && firstVariant !== null
      ? firstVariant as RecordValue
      : {};
    const color = String(variant.colorName || variant.color || '');
    const selectedSizes = Array.isArray(variant.selectedSizes) ? variant.selectedSizes : [];
    const size = String(selectedSizes[0] || 'Free Size');
    const itemId = `${productId}:${encodeURIComponent(color || 'Default')}:${encodeURIComponent(size)}`;
    if (cart.find(item => item.id === itemId)?.quantity === 10000) {
      Alert.alert('Quantity limit', 'A take-order item cannot exceed 10,000 units.');
      return;
    }
    setCart(current => {
      const existing = current.find(item => item.id === itemId);
      if (existing) return current.map(item => item.id === itemId
        ? { ...item, quantity: item.quantity + 1 }
        : item);
      return [...current, {
        id: itemId,
        product_id: productId,
        name: product.name || 'Product',
        image: getProductImageUrl(product) || '',
        price: itemPrice,
        total_price: itemPrice,
        quantity: 1,
        variant_color: color,
        variant_size: size,
        net_gold_weight: product.net_gold_weight,
      }];
    });
  };

  const updateQuantity = (itemId: string, quantity: number) => {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) return;
    setCart(current => current.map(item => item.id === itemId ? { ...item, quantity } : item));
  };

  const updateCustomerField = (field: keyof CustomerForm, value: string) => {
    setCustomer(current => ({ ...current, [field]: value, customer_id: '' }));
  };

  const selectCustomer = (selected?: Customer) => {
    if (!selected) {
      setCustomer(current => ({ ...current, customer_id: '' }));
    } else {
      setCustomer({
        customer_id: String(selected.id),
        name: selected.full_name || '',
        phone: selected.mobile || '',
        email: selected.email || '',
        city: selected.city || '',
        district: selected.district || '',
        state: selected.state || '',
        pincode: selected.pincode || '',
        address: selected.address || '',
      });
    }
    setShowCustomerPicker(false);
  };

  const submitOrder = async () => {
    if (isSaving) return;
    if (!validGstRate) {
      Alert.alert('Invalid GST rate', 'GST rate must be between 0 and 100.');
      return;
    }
    if (!validDiscount) {
      Alert.alert('Invalid discount', discountType === 'Percent'
        ? 'Percentage discount must be between 0 and 100.'
        : 'Enter a valid non-negative discount amount.');
      return;
    }
    if (!validAdvance) {
      Alert.alert('Invalid advance amount', 'Advance must be between zero and the order total.');
      return;
    }
    if (invalidWeight) {
      Alert.alert('Invalid product weight', 'Correct the product net weight before continuing.');
      return;
    }
    if (!customer.name.trim() || !customer.phone.trim()) {
      Alert.alert('Customer details required', 'Enter the customer name and phone number.');
      return;
    }
    if (customer.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) {
      Alert.alert('Invalid email', 'Enter a valid customer email address.');
      return;
    }
    if (!pricedCart.length) {
      Alert.alert('Products required', 'Add at least one product to the take order.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        customer: {
          ...customer,
          name: customer.name.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
          city: customer.city.trim(),
          district: customer.district.trim(),
          state: customer.state.trim(),
          pincode: customer.pincode.trim(),
          address: customer.address.trim(),
        },
        items: pricedCart.map(item => ({
          product_id: item.product_id,
          quantity: item.quantity,
          variant_color: item.variant_color,
          variant_size: item.variant_size,
          ...(item.canEditWeight ? { net_gold_weight: Number(item.net_gold_weight) } : {}),
        })),
        gst_included: gstIncluded,
        gst_rate: Number(gstRate),
        discount_type: discountType,
        discount_value: requestedDiscount,
        advance_amount: initialOrder
          ? Number(initialOrder.advance_amount || 0)
          : Math.min(total, Math.max(0, Number(advanceAmount) || 0)),
      };
      const response = initialOrder
        ? await api.put<TakeOrder>(`/tack-orders/${initialOrder.id}`, payload)
        : await api.post<TakeOrder>('/tack-orders', payload);
      Alert.alert(
        initialOrder ? 'Take order updated' : 'Take order created',
        response.data.order_no || 'Order saved successfully.',
        [
          { text: 'View Take Orders', onPress: onCreated },
          ...(!initialOrder ? [{ text: 'Create Another', onPress: resetForm }] : []),
        ],
      );
      if (initialOrder) onCreated();
    } catch (error) {
      console.error('Failed to save take order:', error);
      Alert.alert(
        initialOrder ? 'Update failed' : 'Order failed',
        getErrorMessage(error, 'Could not save take order.'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    setCart([]);
    setCustomer({ ...EMPTY_CUSTOMER });
    setGstIncluded(false);
    setGstRate('0');
    setDiscountType('Percent');
    setDiscountValue('0');
    setAdvanceAmount('');
    setSearch('');
    setStep('products');
  };

  const filteredCustomers = customers.filter(savedCustomer => {
    const query = customerSearch.trim().toLowerCase();
    return !query || [savedCustomer.full_name, savedCustomer.mobile, savedCustomer.email]
      .some(value => String(value || '').toLowerCase().includes(query));
  });
  const filteredStates = useMemo(() => {
    const query = stateSearch.trim().toLowerCase();
    return INDIAN_STATES.filter(state => state.toLowerCase().includes(query));
  }, [stateSearch]);

  const goToCustomer = () => {
    if (!cart.length) {
      Alert.alert('Products required', 'Add a product before continuing.');
      return;
    }
    if (invalidWeight) {
      Alert.alert('Product pricing unavailable', 'Correct any product weight or rate issue before continuing.');
      return;
    }
    setStep('customer');
  };

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-[#00382E] bg-primary px-4 py-3">
        <View className="flex-1 flex-row items-center">
          <Pressable
            onPress={step === 'products' ? onBack : () => setStep(step === 'summary' ? 'customer' : 'products')}
            className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
            accessibilityRole="button"
            accessibilityLabel={step === 'products' ? 'Back to take orders' : 'Go to previous step'}
          >
            <Text className="text-xl font-bold text-white">‹</Text>
          </Pressable>
          <View className="flex-1">
            <Text className="text-base font-extrabold text-white">
              {initialOrder ? 'Edit Take Order' : 'Create Take Order'}
            </Text>
            <Text className="text-[10px] text-emerald-200">
              {step === 'products' ? 'Choose products' : step === 'customer' ? 'Customer details' : 'Review totals'}
            </Text>
          </View>
        </View>
        {initialOrder ? (
          <Text className="text-xs font-bold text-amber-200">{initialOrder.order_no}</Text>
        ) : null}
      </View>

      <View className="flex-row gap-1.5 px-4 pb-2 pt-3">
        {(['products', 'customer', 'summary'] as const).map((currentStep, index) => {
          const labels = ['Products', 'Customer', 'Summary'];
          const active = step === currentStep;
          return (
            <Pressable
              key={currentStep}
              onPress={() => {
                if (
                  currentStep === 'products' ||
                  (cart.length > 0 &&
                    (currentStep === 'customer' ||
                      (currentStep === 'summary' && step !== 'products')))
                ) {
                  setStep(currentStep);
                }
              }}
              className={`flex-1 flex-row items-center justify-center gap-1 rounded-lg px-1 py-2 ${active ? 'bg-emerald-100' : 'bg-slate-100'}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <View className={`h-5 w-5 items-center justify-center rounded-full ${active ? 'bg-primary' : 'bg-slate-300'}`}>
                <Text className="text-[9px] font-bold text-white">{index + 1}</Text>
              </View>
              <Text className={`text-[10px] font-bold ${active ? 'text-emerald-900' : 'text-slate-500'}`}>{labels[index]}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-5 pt-2"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {step === 'products' ? (
          <>
            <View className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search name, ID, category or metal"
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-800"
                accessibilityLabel="Search products"
              />
              <Text className="mt-2 text-[10px] text-slate-500">
                {loadingProducts ? 'Loading products…' : `${filteredProducts.length} products · Pre-orders are not limited by stock`}
              </Text>
            </View>
            {productsError ? (
              <View className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <Text className="text-xs font-bold text-rose-800">{productsError}</Text>
                <Pressable onPress={() => loadProducts()} className="mt-3 self-start rounded-lg bg-primary px-3 py-2">
                  <Text className="text-xs font-bold text-white">Retry</Text>
                </Pressable>
              </View>
            ) : loadingProducts ? (
              <View className="flex-row flex-wrap justify-between">
                {[0, 1, 2, 3].map(index => (
                  <View key={index} className="mb-3 w-[48%] rounded-2xl border border-slate-200 bg-white p-2.5">
                    <AdminSkeleton className="h-24 w-full rounded-xl" />
                    <View className="mt-2 gap-2">
                      <AdminSkeleton className="h-4 w-4/5 rounded" />
                      <AdminSkeleton className="h-3 w-3/5 rounded" />
                      <AdminSkeleton className="h-8 w-full rounded-lg" />
                    </View>
                  </View>
                ))}
              </View>
            ) : filteredProducts.length ? (
              <View className="flex-row flex-wrap justify-between">
                {filteredProducts.map(product => {
                  const price = getProductPrice(product, rates);
                  const available = product.status === 'Active' && price.price !== null;
                  const image = getProductImageUrl(product);
                  const cartItem = cart.find(item => item.product_id === Number(product.id));
                  return (
                    <View
                      key={String(product.id)}
                      className={`mb-3 w-[48%] overflow-hidden rounded-2xl border shadow-xs ${
                        cartItem ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <View className="relative h-24 w-full items-center justify-center overflow-hidden bg-amber-50">
                        {image ? (
                          <Image source={{ uri: image }} className="h-full w-full" resizeMode="cover" />
                        ) : (
                          <Text className="text-3xl font-black text-amber-800">{(product.name || 'P').slice(0, 1)}</Text>
                        )}
                        {cartItem ? (
                          <View className="absolute right-2 top-2 rounded-full bg-emerald-700 px-2 py-1">
                            <Text className="text-[9px] font-bold text-white">✓ Added</Text>
                          </View>
                        ) : null}
                      </View>
                      <View className="flex-1 p-2.5">
                        <Text className="text-xs font-extrabold text-slate-900" numberOfLines={2}>
                          {product.name || 'Unnamed product'}
                        </Text>
                        <Text className="mt-1 text-[9px] text-slate-500" numberOfLines={1}>
                          ID {product.product_code || product.id}
                        </Text>
                        <Text className="mt-1 text-[10px] font-semibold text-slate-600" numberOfLines={2}>
                          {[product.metal_type, product.purity].filter(Boolean).join(' / ') || product.category || 'Product'}
                        </Text>
                        <Text className={`mt-1 text-xs font-black ${price.price === null ? 'text-rose-700' : 'text-emerald-800'}`} numberOfLines={2}>
                          {price.price === null ? price.error || 'Price unavailable' : formatCurrency(price.price)}
                        </Text>
                        <Pressable
                          onPress={() => addProduct(product)}
                          disabled={!available}
                          className={`mt-3 min-h-9 flex-row items-center justify-center rounded-lg px-2 py-2 ${
                            !available
                              ? 'bg-slate-300'
                              : cartItem
                                ? 'border border-emerald-200 bg-emerald-50'
                                : 'bg-primary'
                          }`}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: !available, selected: Boolean(cartItem) }}
                          accessibilityLabel={
                            cartItem
                              ? `Added ${product.name || 'product'} to take order, quantity ${cartItem.quantity}`
                              : `Add ${product.name || 'product'} to take order`
                          }
                        >
                          <Text className={`text-[10px] font-bold ${
                            available && cartItem ? 'text-emerald-800' : 'text-white'
                          }`}>
                            {!available
                              ? product.status !== 'Active' ? 'Inactive' : 'Unavailable'
                              : cartItem ? `✓ Added · ${cartItem.quantity}` : '＋ Add'}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View className="rounded-2xl border border-dashed border-slate-300 bg-white p-8">
                <Text className="text-center text-sm font-bold text-slate-700">No products found</Text>
                <Text className="mt-1 text-center text-xs text-slate-500">Try another search or add products to the catalog.</Text>
              </View>
            )}
            {ratesError ? (
              <View className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <Text className="text-[10px] font-semibold text-amber-800">{ratesError} Products with metal weights may not be priced.</Text>
              </View>
            ) : null}
          </>
        ) : step === 'summary' ? (
          <>
            <View className="rounded-2xl bg-primary p-4">
              <Text className="text-base font-extrabold text-white">Order Summary</Text>
              <Text className="mt-1 text-[10px] text-emerald-100">{itemCount} items · {pricedCart.length} products</Text>
              <View className="mt-3 gap-3">
                {pricedCart.map(item => (
                  <View key={item.id} className="rounded-xl border border-white/10 bg-white/10 p-3">
                    <View className="flex-row items-start gap-3">
                      <View className="h-16 w-16 items-center justify-center overflow-hidden rounded-lg bg-white/10">
                        {item.image ? (
                          <Image
                            source={{ uri: item.image }}
                            className="h-full w-full"
                            resizeMode="cover"
                            accessibilityLabel={`${item.name} product image`}
                          />
                        ) : (
                          <Text className="text-xl font-black text-emerald-100">
                            {(item.name || 'P').slice(0, 1)}
                          </Text>
                        )}
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs font-bold text-white">{item.name}</Text>
                        <Text className="mt-1 text-[10px] text-emerald-100">
                          {[item.variant_color, item.variant_size].filter(Boolean).join(' / ') || `ID ${item.product_id}`}
                        </Text>
                      </View>
                      <Pressable onPress={() => setCart(current => current.filter(entry => entry.id !== item.id))}>
                        <Text className="text-xs font-bold text-rose-200">Remove</Text>
                      </Pressable>
                    </View>
                    {item.canEditWeight ? (
                      <View className="mt-2 flex-row items-center">
                        <Text className="mr-2 text-[10px] text-emerald-100">Net weight (g)</Text>
                        <TextInput
                          value={String(item.net_gold_weight ?? '')}
                          onChangeText={value => setCart(current => current.map(entry =>
                            entry.id === item.id ? { ...entry, net_gold_weight: value } : entry,
                          ))}
                          keyboardType="decimal-pad"
                          className="w-24 rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-xs font-bold text-white"
                          accessibilityLabel={`Net weight in grams for ${item.name}`}
                        />
                      </View>
                    ) : null}
                    {item.netWeightError ? (
                      <Text className="mt-1 text-[10px] font-semibold text-rose-200">{item.netWeightError}</Text>
                    ) : null}
                    <View className="mt-2 flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3">
                        <Pressable
                          onPress={() => updateQuantity(item.id, Math.max(1, item.quantity - 1))}
                          disabled={item.quantity <= 1}
                          className="h-7 w-7 items-center justify-center rounded-lg border border-white/20"
                        >
                          <Text className="font-bold text-white">−</Text>
                        </Pressable>
                        <Text className="text-xs font-bold text-white">{item.quantity}</Text>
                        <Pressable onPress={() => updateQuantity(item.id, item.quantity + 1)} className="h-7 w-7 items-center justify-center rounded-lg border border-white/20">
                          <Text className="font-bold text-white">+</Text>
                        </Pressable>
                      </View>
                      <Text className="text-xs font-extrabold text-white">{formatCurrency(item.total_price)}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
            <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <MoneyRow label="Subtotal" value={subTotal} />
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-slate-600">GST rate (%)</Text>
                <TextInput
                  value={gstRate}
                  onChangeText={setGstRate}
                  keyboardType="decimal-pad"
                  className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right text-xs text-slate-800"
                  accessibilityLabel="GST rate percentage"
                />
              </View>
              {!validGstRate ? <Text className="text-[10px] font-semibold text-rose-700">GST must be from 0 to 100.</Text> : null}
              <Pressable onPress={() => setGstIncluded(current => !current)} className="flex-row items-center gap-2">
                <View className={`h-5 w-5 items-center justify-center rounded border ${gstIncluded ? 'border-primary bg-primary' : 'border-slate-300 bg-white'}`}>
                  {gstIncluded ? <Text className="text-xs font-black text-white">✓</Text> : null}
                </View>
                <Text className="text-xs font-semibold text-slate-700">Apply GST to this order</Text>
              </Pressable>
              <MoneyRow label={`GST${gstIncluded ? ` (${gstRate}%)` : ''}`} value={gstAmount} />
              <View className="flex-row items-center gap-2">
                <Pressable onPress={() => setDiscountType(current => current === 'Percent' ? 'Fixed' : 'Percent')} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <Text className="text-[10px] font-bold text-slate-700">{discountType === 'Percent' ? 'Percent' : 'Fixed amount'}</Text>
                </Pressable>
                <TextInput
                  value={discountValue}
                  onChangeText={setDiscountValue}
                  keyboardType="decimal-pad"
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right text-xs text-slate-800"
                  accessibilityLabel={discountType === 'Percent' ? 'Discount percentage' : 'Discount amount'}
                />
                <Text className="text-xs text-slate-500">{discountType === 'Percent' ? '%' : '₹'}</Text>
              </View>
              <MoneyRow label="Discount applied" value={discount} />
              <View className="flex-row items-center justify-between border-t border-slate-100 pt-3">
                <Text className="text-sm font-extrabold text-slate-800">Grand Total</Text>
                <Text className="text-lg font-black text-emerald-800">{formatCurrency(total)}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-slate-600">Advance amount</Text>
                <TextInput
                  value={initialOrder ? String(initialOrder.advance_amount ?? 0) : advanceAmount}
                  onChangeText={value => {
                    if (value === '') {
                      setAdvanceAmount('');
                    } else {
                      setAdvanceAmount(String(Math.min(total, Math.max(0, Number(value) || 0))));
                    }
                  }}
                  editable={!initialOrder}
                  keyboardType="decimal-pad"
                  className="w-28 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right text-xs text-slate-800"
                  accessibilityLabel="Advance amount"
                />
              </View>
              {initialOrder ? <Text className="text-[10px] text-slate-500">Advance received is preserved when editing this order.</Text> : null}
              <MoneyRow label="Balance due" value={balanceDue} />
            </View>
          </>
        ) : (
          <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <View>
              <Text className="text-base font-extrabold text-slate-900">Customer & delivery details</Text>
              <Text className="mt-1 text-xs text-slate-500">Enter who placed this pre-order.</Text>
            </View>
            <Pressable
              onPress={() => setShowCustomerPicker(true)}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3"
              accessibilityRole="button"
            >
              <Text className="text-xs font-bold text-emerald-800">
                {customersLoading ? 'Loading saved customers…' : customer.customer_id ? 'Change saved customer' : 'Choose saved customer (optional)'}
              </Text>
            </Pressable>
            <Field label="Customer name *" value={customer.name} onChangeText={value => updateCustomerField('name', value)} placeholder="Enter customer name" />
            <Field label="Phone number *" value={customer.phone} onChangeText={value => updateCustomerField('phone', value)} placeholder="Enter phone number" keyboardType="phone-pad" />
            <Field label="Email address" value={customer.email} onChangeText={value => updateCustomerField('email', value)} placeholder="Optional" keyboardType="email-address" />
            <Field label="City" value={customer.city} onChangeText={value => updateCustomerField('city', value)} placeholder="Enter city" />
            <Field label="District" value={customer.district} onChangeText={value => updateCustomerField('district', value)} placeholder="Enter district" />
            <View>
              <Text className="mb-1.5 text-xs font-bold text-slate-600">State / UT</Text>
              <Pressable
                onPress={() => {
                  setStateSearch('');
                  setShowStatePicker(true);
                }}
                className="min-h-12 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-3"
                accessibilityRole="button"
                accessibilityLabel="Choose state"
                accessibilityHint="Opens the state and union territory list"
              >
                <Text className={`text-sm ${customer.state ? 'font-medium text-slate-800' : 'text-slate-400'}`}>
                  {customer.state || 'Select state / UT'}
                </Text>
                <Text className="text-base text-slate-400">⌄</Text>
              </Pressable>
            </View>
            <Field label="PIN code" value={customer.pincode} onChangeText={value => updateCustomerField('pincode', value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit PIN code" keyboardType="numeric" />
            <Field label="Address" value={customer.address} onChangeText={value => updateCustomerField('address', value)} placeholder="Enter address (optional)" multiline />
          </View>
        )}

      </ScrollView>

      <View className="border-t border-slate-200 bg-white px-4 py-3">
        <View className="flex-row gap-2">
          {step === 'products' ? (
            <Pressable
              onPress={goToCustomer}
              disabled={!cart.length || invalidWeight}
              className={`flex-1 items-center rounded-xl py-3.5 ${cart.length && !invalidWeight ? 'bg-primary' : 'bg-slate-300'}`}
              accessibilityRole="button"
              accessibilityLabel="Continue to customer details"
            >
              <Text className="text-sm font-extrabold text-white">Next · {itemCount} item{itemCount === 1 ? '' : 's'}</Text>
            </Pressable>
          ) : step === 'customer' ? (
            <>
              <Pressable onPress={() => setStep('products')} className="flex-1 items-center rounded-xl border border-slate-200 bg-white py-3.5">
                <Text className="text-sm font-bold text-slate-700">Products</Text>
              </Pressable>
              <Pressable
                onPress={() => setStep('summary')}
                disabled={!cart.length || invalidWeight}
                className={`flex-1 items-center rounded-xl py-3.5 ${cart.length && !invalidWeight ? 'bg-primary' : 'bg-slate-300'}`}
                accessibilityRole="button"
                accessibilityLabel="Continue to order summary"
              >
                <Text className="text-sm font-extrabold text-white">Order Summary</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable onPress={() => setStep('customer')} className="flex-1 items-center rounded-xl border border-slate-200 bg-white py-3.5">
                <Text className="text-sm font-bold text-slate-700">Customer Details</Text>
              </Pressable>
              <Pressable
                onPress={submitOrder}
                disabled={isSaving || !customer.name.trim() || !customer.phone.trim() || !cart.length || invalidWeight || !validGstRate || !validDiscount || !validAdvance}
                className={`flex-1 flex-row items-center justify-center gap-2 rounded-xl py-3.5 ${isSaving ? 'bg-emerald-800/60' : 'bg-primary'}`}
              >
                {isSaving ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text className="text-sm font-extrabold text-white">
                  {isSaving ? 'Saving…' : initialOrder ? 'Update Take Order' : 'Add Take Order'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      <Modal
        transparent
        visible={showCustomerPicker}
        animationType="slide"
        onRequestClose={() => setShowCustomerPicker(false)}
      >
        <View className="flex-1 justify-end bg-slate-950/40">
          <View className="max-h-[80%] rounded-t-3xl bg-white px-4 pb-8 pt-5">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-base font-extrabold text-slate-900">Saved customers</Text>
              <Pressable onPress={() => setShowCustomerPicker(false)}>
                <Text className="text-xl text-slate-500">×</Text>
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
            <ScrollView keyboardShouldPersistTaps="handled">
              <Pressable onPress={() => selectCustomer()} className="mb-2 rounded-xl border border-slate-200 p-3">
                <Text className="text-xs font-bold text-slate-700">Manual entry</Text>
              </Pressable>
              {filteredCustomers.map(savedCustomer => (
                <Pressable
                  key={String(savedCustomer.id)}
                  onPress={() => selectCustomer(savedCustomer)}
                  className="mb-2 rounded-xl border border-slate-200 p-3"
                >
                  <Text className="text-sm font-bold text-slate-800">{savedCustomer.full_name}</Text>
                  <Text className="mt-0.5 text-xs text-slate-500">{savedCustomer.mobile}{savedCustomer.email ? ` · ${savedCustomer.email}` : ''}</Text>
                </Pressable>
              ))}
              {!customersLoading && filteredCustomers.length === 0 ? (
                <Text className="py-5 text-center text-xs text-slate-500">No saved customers found.</Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        transparent
        visible={showStatePicker}
        animationType="slide"
        onRequestClose={() => setShowStatePicker(false)}
      >
        <View className="flex-1 justify-end bg-slate-950/40">
          <Pressable
            className="absolute inset-0"
            onPress={() => setShowStatePicker(false)}
            accessibilityRole="button"
            accessibilityLabel="Close state options"
          />
          <View className="max-h-[80%] rounded-t-3xl bg-white px-4 pb-8 pt-5">
            <View className="mb-3 flex-row items-center justify-between">
              <View>
                <Text className="text-base font-extrabold text-slate-900">Select State / UT</Text>
                <Text className="mt-1 text-[10px] text-slate-500">Choose the customer&apos;s state or union territory.</Text>
              </View>
              <Pressable
                onPress={() => setShowStatePicker(false)}
                className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                accessibilityRole="button"
                accessibilityLabel="Close state options"
              >
                <Text className="text-lg font-bold text-slate-500">×</Text>
              </Pressable>
            </View>
            <TextInput
              value={stateSearch}
              onChangeText={setStateSearch}
              placeholder="Search states and UTs"
              placeholderTextColor="#94A3B8"
              className="mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-800"
              accessibilityLabel="Search states"
            />
            <ScrollView keyboardShouldPersistTaps="handled">
              {filteredStates.map(state => {
                const selected = customer.state === state;
                return (
                  <Pressable
                    key={state}
                    onPress={() => {
                      setCustomer(current => ({ ...current, state, customer_id: '' }));
                      setStateSearch('');
                      setShowStatePicker(false);
                    }}
                    className={`mb-2 flex-row items-center justify-between rounded-xl border px-3.5 py-3 ${
                      selected ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'
                    }`}
                    accessibilityRole="button"
                    accessibilityLabel={`Select state ${state}`}
                    accessibilityState={{ selected }}
                  >
                    <Text className={`text-sm ${selected ? 'font-bold text-emerald-800' : 'text-slate-700'}`}>
                      {state}
                    </Text>
                    {selected ? <Text className="text-sm font-extrabold text-emerald-700">✓</Text> : null}
                  </Pressable>
                );
              })}
              {filteredStates.length === 0 ? (
                <Text className="py-6 text-center text-xs text-slate-500">No states or union territories match your search.</Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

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
    <View>
      <Text className="mb-1.5 text-xs font-bold text-slate-600">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
        textAlignVertical={multiline ? 'top' : 'center'}
        className={`rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 ${multiline ? 'min-h-20' : ''}`}
        accessibilityLabel={label}
      />
    </View>
  );
}

function MoneyRow({ label, value }: { label: string; value: unknown }) {
  return (
    <View className="flex-row justify-between">
      <Text className="text-xs text-slate-500">{label}</Text>
      <Text className="text-xs font-bold text-slate-800">{formatCurrency(value)}</Text>
    </View>
  );
}

export default TakeOrderCreate;
