import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../../api';
import AdminFilterSelect from '../Components/AdminFilterSelect';
import AdminSkeleton from '../Components/AdminSkeleton';
import AdminSearchInput from '../Components/AdminSearchInput';
import AdminStatCard from '../Components/AdminStatCard';

type Props = {
  onBack: () => void;
};

type ProductName = {
  id: string | number;
  name_en: string;
  name_ta: string;
  status: 'Active' | 'Inactive';
};

type ProductNameForm = Pick<ProductName, 'name_en' | 'name_ta'>;

const EMPTY_FORM: ProductNameForm = { name_en: '', name_ta: '' };
const PAGE_SIZE = 20;
const STATUS_FILTERS = [
  { label: 'All statuses', value: 'All' },
  { label: 'Active', value: 'Active' },
  { label: 'Inactive', value: 'Inactive' },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]['value'];

const getProductNames = (data: unknown): ProductName[] => {
  if (
    !Array.isArray(data) ||
    !data.every(
      item =>
        typeof item === 'object' &&
        item !== null &&
        'id' in item &&
        (typeof item.id === 'string' || typeof item.id === 'number') &&
        'name_en' in item &&
        typeof item.name_en === 'string' &&
        'name_ta' in item &&
        typeof item.name_ta === 'string' &&
        (!('status' in item) ||
          item.status === 'Active' ||
          item.status === 'Inactive'),
    )
  ) {
    throw new Error('The server returned an invalid product name list.');
  }

  return data.map(item => ({
    id: item.id,
    name_en: item.name_en,
    name_ta: item.name_ta,
    status: item.status === 'Inactive' ? 'Inactive' : 'Active',
  }));
};

const getProductName = (data: unknown): ProductName => {
  const rows = getProductNames([data]);
  if (!rows.length) {
    throw new Error('The server returned an invalid product name.');
  }
  return rows[0];
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (typeof error === 'object' && error !== null) {
    if ('response' in error) {
      const response = error.response;
      if (typeof response === 'object' && response !== null && 'data' in response) {
        const responseData = response.data;
        if (
          typeof responseData === 'object' &&
          responseData !== null &&
          'message' in responseData &&
          typeof responseData.message === 'string' &&
          responseData.message
        ) {
          return responseData.message;
        }
      }
    }
    if ('message' in error && typeof error.message === 'string' && error.message) {
      return error.message;
    }
  }
  return fallback;
};

function ProductNames({ onBack }: Props) {
  const insets = useSafeAreaInsets();
  const [productNames, setProductNames] = useState<ProductName[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [form, setForm] = useState<ProductNameForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<ProductName['id'] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFormVisible, setIsFormVisible] = useState(false);
  const [modalHeight, setModalHeight] = useState(0);
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const activeCount = productNames.filter(item => item.status === 'Active').length;
  const inactiveCount = productNames.length - activeCount;
  const filteredProductNames = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...productNames]
      .sort((a, b) => a.name_en.localeCompare(b.name_en))
      .filter(item => {
        const matchesStatus = statusFilter === 'All' || item.status === statusFilter;
        const matchesSearch = !query ||
          item.name_en.toLowerCase().includes(query) ||
          item.name_ta.toLowerCase().includes(query);
        return matchesStatus && matchesSearch;
      });
  }, [productNames, search, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(filteredProductNames.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleProductNames = filteredProductNames.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const loadProductNames = useCallback(async (signal?: AbortSignal) => {
    setError('');
    setIsLoading(true);
    try {
      const { data } = await api.get<unknown>('/product-names', { signal });
      setProductNames(getProductNames(data));
    } catch (requestError) {
      if (signal?.aborted) return;
      console.error('Failed to load bilingual product names:', requestError);
      setError(
        getErrorMessage(requestError, 'Could not load product names. Try again.'),
      );
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadProductNames(controller.signal);
    return () => controller.abort();
  }, [loadProductNames]);

  useEffect(() => {
    if (!isFormVisible || Platform.OS !== 'android') return;

    const showSubscription = Keyboard.addListener('keyboardDidShow', event => {
      setKeyboardTop(event.endCoordinates.screenY);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardTop(null);
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [isFormVisible]);

  const keyboardBottomInset =
    Platform.OS === 'android' && keyboardTop !== null
      ? Math.max(0, modalHeight - keyboardTop)
      : 0;
  const sheetLayoutStyle = {
    marginBottom: keyboardBottomInset,
    paddingBottom: Math.max(24, insets.bottom + 16),
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const openAddForm = () => {
    resetForm();
    setFormError('');
    setIsFormVisible(true);
  };

  const closeForm = () => {
    if (isSaving) return;
    setIsFormVisible(false);
    setKeyboardTop(null);
    setFormError('');
    resetForm();
  };

  const saveProductName = async () => {
    const payload = {
      name_en: form.name_en.trim(),
      name_ta: form.name_ta.trim(),
      status:
        editingId === null
          ? 'Active'
          : productNames.find(item => String(item.id) === String(editingId))
              ?.status ?? 'Active',
    };

    if (!payload.name_en || !payload.name_ta) {
      setFormError('Enter the product name in both English and Tamil.');
      return;
    }
    if (payload.name_en.length > 150 || payload.name_ta.length > 150) {
      setFormError('Product names must be 150 characters or fewer.');
      return;
    }

    setIsSaving(true);
    setFormError('');
    setNotice('');
    try {
      if (editingId !== null) {
        const { data } = await api.put<unknown>(
          `/product-names/${encodeURIComponent(String(editingId))}`,
          payload,
        );
        const updated = getProductName(data);
        setProductNames(current =>
          current
            .map(item =>
              String(item.id) === String(editingId) ? updated : item,
            )
            .sort((a, b) => a.name_en.localeCompare(b.name_en)),
        );
        setNotice('Product name updated.');
      } else {
        const { data } = await api.post<unknown>('/product-names', payload);
        const created = getProductName(data);
        setProductNames(current =>
          [...current, created].sort((a, b) => a.name_en.localeCompare(b.name_en)),
        );
        setNotice('Bilingual product name added.');
      }
      resetForm();
      setIsFormVisible(false);
    } catch (requestError) {
      console.error('Failed to save bilingual product name:', requestError);
      setFormError(getErrorMessage(requestError, 'Could not save product name.'));
    } finally {
      setIsSaving(false);
    }
  };

  const editProductName = (item: ProductName) => {
    setEditingId(item.id);
    setForm({ name_en: item.name_en, name_ta: item.name_ta });
    setFormError('');
    setError('');
    setNotice('');
    setIsFormVisible(true);
  };

  const toggleProductNameStatus = async (item: ProductName) => {
    const nextStatus = item.status === 'Active' ? 'Inactive' : 'Active';
    setUpdatingId(String(item.id));
    setError('');
    setNotice('');
    try {
      const { data } = await api.put<unknown>(
        `/product-names/${encodeURIComponent(String(item.id))}`,
        { name_en: item.name_en, name_ta: item.name_ta, status: nextStatus },
      );
      const updated = getProductName(data);
      setProductNames(current =>
        current.map(row =>
          String(row.id) === String(item.id) ? updated : row,
        ),
      );
      setNotice(
        updated.status === 'Active'
          ? 'Product name activated.'
          : 'Product name deactivated.',
      );
    } catch (requestError) {
      console.error('Failed to change product name status:', requestError);
      setError(
        getErrorMessage(requestError, 'Could not update product name status.'),
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <View className="h-16 flex-row items-center border-b border-[#00382E] bg-primary px-4">
        <Pressable
          onPress={onBack}
          className="mr-3 h-10 w-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-900/40"
          accessibilityRole="button"
          accessibilityLabel="Back to more options"
        >
          <Text className="text-xl font-bold text-white">‹</Text>
        </Pressable>
        <View className="flex-1">
          <Text className="text-base font-extrabold tracking-wide text-white">
            Bilingual Product Names
          </Text>
          <Text className="text-[10px] font-medium text-emerald-200">
            English and Tamil names for manual billing
          </Text>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="px-4 pb-24 pt-4"
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View className="mb-3 flex-row items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
            <Text className="flex-1 text-sm font-semibold text-rose-800">
              {error}
            </Text>
            <Pressable
              onPress={() => loadProductNames()}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Retry loading product names"
            >
              <Text className="text-xs font-bold text-rose-800">Retry</Text>
            </Pressable>
          </View>
        ) : null}
        {notice ? (
          <View className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <Text className="text-sm font-semibold text-emerald-800">{notice}</Text>
          </View>
        ) : null}

        {isLoading ? (
          <View className="mb-2 flex-row flex-wrap justify-between">
            {[0, 1, 2].map(index => (
              <View
                key={index}
                className="mb-3 h-[108px] w-[31.5%] justify-between rounded-[18px] border-2 border-[#E6BF5A] bg-[#063D32] p-3"
              >
                <View className="flex-row items-center">
                  <AdminSkeleton className="mr-2 h-6 w-1 rounded-full bg-[#416A5E]" />
                  <AdminSkeleton className="h-3 w-2/3 rounded bg-[#416A5E]" />
                </View>
                <AdminSkeleton className="h-7 w-1/2 rounded bg-[#416A5E]" />
              </View>
            ))}
          </View>
        ) : (
          <View className="mb-2 flex-row flex-wrap justify-between">
            <AdminStatCard label="Total names" value={productNames.length} icon="list" tone="green" columns={3} />
            <AdminStatCard label="Active" value={activeCount} icon="check" tone="blue" columns={3} />
            <AdminStatCard label="Inactive" value={inactiveCount} icon="pause" tone="purple" columns={3} />
          </View>
        )}

        <View className="mb-3">
          <AdminSearchInput
            value={search}
            onChangeText={value => {
              setSearch(value);
              setCurrentPage(1);
            }}
            placeholder="Search English or Tamil names"
            accessibilityLabel="Search product names"
          />
        </View>
        <View className="mb-4 flex-row gap-2">
          <AdminFilterSelect
            title="Filter by status"
            value={statusFilter}
            options={STATUS_FILTERS}
            onSelect={value => {
              setStatusFilter(value);
              setCurrentPage(1);
            }}
          />
        </View>

        {isLoading ? (
          <View>
            {[0, 1, 2, 3].map(index => (
              <View
                key={index}
                className="mb-3 overflow-hidden rounded-2xl border border-[#E9DFC8] bg-white shadow-sm"
              >
                <AdminSkeleton className="h-1 bg-[#F0DFAE]" />
                <View className="p-4">
                  <View className="flex-row items-center gap-3">
                    <AdminSkeleton className="h-12 w-12 rounded-xl" />
                    <View className="flex-1 gap-2">
                      <AdminSkeleton className="h-3 w-20 rounded" />
                      <AdminSkeleton className="h-4 w-3/4 rounded" />
                      <AdminSkeleton className="h-3 w-1/2 rounded" />
                    </View>
                    <AdminSkeleton className="h-6 w-16 rounded-full" />
                  </View>
                  <View className="mt-4 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-3">
                    <AdminSkeleton className="h-3 w-20 rounded" />
                    <AdminSkeleton className="mt-2 h-4 w-2/3 rounded" />
                  </View>
                  <View className="mt-4 flex-row justify-end gap-2">
                    <AdminSkeleton className="h-10 flex-1 rounded-xl" />
                    <AdminSkeleton className="h-10 flex-1 rounded-xl" />
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : productNames.length === 0 ? (
          <View className="items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8">
            <Text className="text-center text-sm text-slate-500">
              No product names yet. Tap Add New to create one.
            </Text>
          </View>
        ) : filteredProductNames.length === 0 ? (
          <View className="items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8">
            <Text className="text-center text-sm font-semibold text-slate-700">
              No product names match your filters.
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500">
              Try a different search or status.
            </Text>
          </View>
        ) : (
          visibleProductNames.map(item => (
              <View
                key={String(item.id)}
                className="mb-4 overflow-hidden rounded-2xl border border-[#E9DFC8] bg-white shadow-sm"
              >
                <View
                  className={`h-1 ${
                    item.status === 'Active' ? 'bg-[#D4A017]' : 'bg-slate-300'
                  }`}
                />
                <View className="p-4">
                  <View className="flex-row items-center gap-3">
                    <View className="h-12 w-12 items-center justify-center rounded-xl border border-[#F0DFAE] bg-[#FFF9E8]">
                      <Text className="text-[10px] font-extrabold tracking-wide text-[#8A6A22]">
                        EN
                      </Text>
                      <Text className="text-xs font-bold text-primary">அ</Text>
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                        English name
                      </Text>
                      <Text
                        className="mt-1 text-base font-extrabold text-slate-900"
                        numberOfLines={2}
                      >
                        {item.name_en}
                      </Text>
                    </View>
                    <View
                      className={`flex-row items-center rounded-full px-2.5 py-1.5 ${
                        item.status === 'Active' ? 'bg-emerald-50' : 'bg-slate-100'
                      }`}
                    >
                      <View
                        className={`mr-1.5 h-1.5 w-1.5 rounded-full ${
                          item.status === 'Active'
                            ? 'bg-emerald-600'
                            : 'bg-slate-400'
                        }`}
                      />
                      <Text
                        className={`text-[10px] font-bold ${
                          item.status === 'Active'
                            ? 'text-emerald-800'
                            : 'text-slate-600'
                        }`}
                      >
                        {item.status}
                      </Text>
                    </View>
                  </View>

                  <View className="mt-4 rounded-xl border border-[#F1EADB] bg-[#FBF9F4] px-3.5 py-3">
                    <Text className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#8A6A22]">
                      Tamil name
                    </Text>
                    <Text
                      className="mt-1 text-sm font-semibold leading-5 text-slate-700"
                      numberOfLines={2}
                    >
                      {item.name_ta}
                    </Text>
                  </View>

                  <View className="mt-3 flex-row gap-2">
                    <Pressable
                      onPress={() => editProductName(item)}
                      className="min-h-10 flex-1 items-center justify-center rounded-xl border border-[#E9DFC8] bg-[#FFF9E8] px-3 py-2 active:bg-[#FFF1C7]"
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${item.name_en}`}
                    >
                      <Text className="text-xs font-bold text-[#806000]">
                        Edit name
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => toggleProductNameStatus(item)}
                      disabled={updatingId === String(item.id)}
                      className={`min-h-10 flex-1 items-center justify-center rounded-xl px-3 py-2 ${
                        item.status === 'Active'
                          ? 'bg-rose-50 active:bg-rose-100'
                          : 'bg-emerald-50 active:bg-emerald-100'
                      }`}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.status === 'Active' ? 'Deactivate' : 'Activate'} ${item.name_en}`}
                    >
                      <Text
                        className={`text-xs font-bold ${
                          item.status === 'Active'
                            ? 'text-rose-700'
                            : 'text-emerald-800'
                        }`}
                      >
                        {updatingId === String(item.id)
                          ? 'Saving...'
                          : item.status === 'Active'
                            ? 'Deactivate'
                            : 'Activate'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
          ))
        )}

        {!isLoading && filteredProductNames.length > PAGE_SIZE ? (
          <View className="mt-1 flex-row items-center justify-between rounded-xl border border-slate-200 bg-surface px-4 py-3">
            <Text className="text-xs text-slate-500">
              {`${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                safePage * PAGE_SIZE,
                filteredProductNames.length,
              )} of ${filteredProductNames.length}`}
            </Text>
            <View className="flex-row items-center gap-3">
              <Pressable
                className="h-9 w-9 items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40"
                onPress={() => setCurrentPage(page => Math.max(1, page - 1))}
                disabled={safePage <= 1}
                accessibilityRole="button"
                accessibilityLabel="Previous product name page"
              >
                <Text className="text-lg text-slate-700">‹</Text>
              </Pressable>
              <Text className="text-xs font-bold text-slate-600">
                {safePage} / {totalPages}
              </Text>
              <Pressable
                className="h-9 w-9 items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40"
                onPress={() => setCurrentPage(page => Math.min(totalPages, page + 1))}
                disabled={safePage >= totalPages}
                accessibilityRole="button"
                accessibilityLabel="Next product name page"
              >
                <Text className="text-lg text-slate-700">›</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <Pressable
        onPress={openAddForm}
        className="absolute bottom-5 right-5 h-14 w-14 items-center justify-center rounded-full bg-primary shadow-lg active:opacity-80"
        accessibilityRole="button"
        accessibilityLabel="Add new product name"
      >
        <Text className="text-3xl font-semibold leading-8 text-white">+</Text>
      </Pressable>

      <Modal
        visible={isFormVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={closeForm}
      >
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            className="flex-1 justify-end bg-black/55"
            onLayout={event => setModalHeight(event.nativeEvent.layout.height)}
          >
            <Pressable
              className="absolute inset-0"
              onPress={closeForm}
              accessibilityRole="button"
              accessibilityLabel="Close product name form"
            />
            <View
              className="max-h-[90%] rounded-t-3xl bg-white px-5 pb-8 pt-5"
              style={sheetLayoutStyle}
            >
              <View className="mb-4 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-lg font-extrabold text-slate-900">
                    {editingId === null ? 'Add New' : 'Edit Product Name'}
                  </Text>
                  <Text className="mt-1 text-xs text-slate-500">
                    Enter the English and Tamil names.
                  </Text>
                </View>
                <Pressable
                  onPress={closeForm}
                  disabled={isSaving}
                  className="h-9 w-9 items-center justify-center rounded-full bg-slate-100"
                  accessibilityRole="button"
                  accessibilityLabel="Close product name form"
                >
                  <Text className="text-lg font-bold text-slate-600">×</Text>
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {formError ? (
                  <View className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
                    <Text className="text-sm font-semibold text-rose-800">
                      {formError}
                    </Text>
                  </View>
                ) : null}

                <Text className="mb-1 text-xs font-bold text-slate-600">
                  Product Name (English) *
                </Text>
                <TextInput
                  value={form.name_en}
                  onChangeText={value =>
                    setForm(current => ({ ...current, name_en: value }))
                  }
                  placeholder="Add English product name"
                  placeholderTextColor="#94A3B8"
                  maxLength={150}
                  autoCapitalize="words"
                  autoCorrect={false}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800"
                  accessibilityLabel="Product name in English"
                />

                <Text className="mb-1 mt-3 text-xs font-bold text-slate-600">
                  Product Name (Tamil) *
                </Text>
                <TextInput
                  value={form.name_ta}
                  onChangeText={value =>
                    setForm(current => ({ ...current, name_ta: value }))
                  }
                  placeholder="தமிழ் பொருளின் பெயரைச் சேர்க்கவும்"
                  placeholderTextColor="#94A3B8"
                  maxLength={150}
                  autoCorrect={false}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800"
                  accessibilityLabel="Product name in Tamil"
                />
              </ScrollView>

              <View className="mt-4 flex-row gap-2">
                {editingId !== null ? (
                  <Pressable
                    onPress={closeForm}
                    disabled={isSaving}
                    className="min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
                    accessibilityRole="button"
                    accessibilityLabel="Cancel product name edit"
                  >
                    <Text className="text-sm font-semibold text-slate-700">
                      Cancel
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={saveProductName}
                  disabled={isSaving}
                  className="min-h-11 flex-1 items-center justify-center rounded-xl bg-primary px-4 py-3 active:opacity-80 disabled:opacity-60"
                  accessibilityRole="button"
                  accessibilityLabel={
                    editingId === null
                      ? 'Add bilingual product name'
                      : 'Update bilingual product name'
                  }
                >
                  {isSaving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-sm font-bold text-white">
                      {editingId === null ? 'Add New' : 'Update Name'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

export default ProductNames;
