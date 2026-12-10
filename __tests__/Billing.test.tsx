import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import api from '../src/api';
import Billing from '../src/Admin/Screens/Billing';

jest.mock('../src/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
  API_BASE_URL: '',
}));

jest.mock('react-native-fs', () => ({
  __esModule: true,
  default: {
    CachesDirectoryPath: '/tmp',
    writeFile: jest.fn(),
    exists: jest.fn(),
    unlink: jest.fn(),
    stat: jest.fn(),
    readFile: jest.fn(),
  },
}));

jest.mock('@react-native-documents/picker', () => ({
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: jest.fn(() => false),
  keepLocalCopy: jest.fn(),
  pick: jest.fn(),
  saveDocuments: jest.fn(),
  types: { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
}));

jest.mock('../src/Components/AppAlert', () => ({
  Alert: { alert: jest.fn() },
}));

jest.mock('@react-native-vector-icons/ionicons', () => ({
  Ionicons: () => null,
}));

jest.mock('../src/Admin/Components/AdminStatCard', () => () => null);
jest.mock('../src/Admin/Screens/nativePrint', () => ({
  printHtmlDocument: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const pressButton = (
  renderer: ReactTestRenderer.ReactTestRenderer,
  label: string,
) => {
  const button = renderer.root.findByProps({ accessibilityLabel: label });
  if (!button.props.onPress) throw new Error(`${label} button was not rendered.`);
  act(() => button.props.onPress());
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockImplementation((path: string) => {
    if (path === '/customers') {
      return Promise.resolve({
        data: [{
          id: 42,
          full_name: 'Anu Kumar',
          mobile: '9876543210',
          email: 'anu@example.test',
          address: '12 Market Road',
          city: 'Chennai',
        }],
      });
    }
    if (path === '/billings') return Promise.resolve({ data: [] });
    if (path === '/products') return Promise.resolve({ data: [] });
    if (path === '/product-names') {
      return Promise.resolve({
        data: [{
          id: 7,
          name_en: 'Gold Necklace',
          name_ta: 'தங்க நெக்லஸ்',
          status: 'Active',
        }],
      });
    }
    if (path === '/categories') {
      return Promise.resolve({ data: [{ name: 'Gold Jewellery', status: 'Active' }] });
    }
    if (path === '/metals') {
      return Promise.resolve({ data: [{ name: 'Gold', purity: '916', status: 'Active' }] });
    }
    if (path === '/gold-rates/current') {
      return Promise.resolve({
        data: { rates: [{ metal_type: 'Gold', purity: '916', rate_per_gram: 6000 }] },
      });
    }
    if (path === '/funds/accounts') return Promise.resolve({ data: [] });
    return Promise.resolve({ data: [] });
  });
  (api.post as jest.Mock).mockResolvedValue({ data: { id: 123, invoice_no: 'INV-123' } });
});

test('selects a saved customer and saves a manual product with its pricing fields', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<Billing />);
    await new Promise<void>(resolve => setImmediate(resolve));
  });

  act(() => {
    renderer.root.findByProps({ accessibilityLabel: 'Use manual entry' }).props.onPress();
  });
  act(() => {
    renderer.root.findByProps({ accessibilityLabel: 'Select saved product name' }).props.onPress();
  });
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Select Gold Necklace · தங்க நெக்லஸ்' })
      .props.onPress();
  });

  act(() => {
    renderer.root.findByProps({ accessibilityLabel: 'Gross weight (g) *' }).props.onChangeText('2');
    renderer.root.findByProps({ accessibilityLabel: 'Making charge (%)' }).props.onChangeText('5');
    renderer.root.findByProps({ accessibilityLabel: 'Wastage (%)' }).props.onChangeText('2');
  });
  pressButton(renderer, 'Add manual product');

  act(() => {
    renderer.root.findByProps({ accessibilityLabel: 'Preview selected products' }).props.onPress();
  });
  expect(
    renderer.root.findAllByType(Text).some(node => node.props.children === 'தங்க நெக்லஸ்'),
  ).toBe(true);
  expect(
    renderer.root.findAllByType(Text).some(node => node.props.children === '₹12,840'),
  ).toBe(true);

  pressButton(renderer, 'Continue to customer details');
  pressButton(renderer, 'Choose saved customer');
  pressButton(renderer, 'Select saved customer Anu Kumar');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Customer name *' }).props.value).toBe('Anu Kumar');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Phone number *' }).props.value).toBe('9876543210');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Email' }).props.value).toBe('anu@example.test');
  pressButton(renderer, 'Continue');
  const saveButton = renderer.root.findByProps({ accessibilityLabel: 'Save bill' });
  await act(async () => {
    await saveButton.props.onPress();
  });

  expect(api.post).toHaveBeenCalledWith('/billings', expect.objectContaining({
    customers: [expect.objectContaining({
      customer_id: '42',
      name: 'Anu Kumar',
      phone: '9876543210',
      email: 'anu@example.test',
      address: '12 Market Road, Chennai',
    })],
    products: [expect.objectContaining({
      manual_entry: true,
      product_name_id: 7,
      product_name: 'Gold Necklace',
      product_name_ta: 'தங்க நெக்லஸ்',
      metal_type: 'Gold',
      purity: '22K',
      gross_weight: 2,
      stone_weight: 0,
      net_gold_weight: 2,
      making_charge_type: 'Percentage',
      making_charge: 5,
      wastage_type: 'Percentage',
      wastage: 2,
      rate_per_gram: 6000,
    })],
  }));
  act(() => renderer.unmount());
});
