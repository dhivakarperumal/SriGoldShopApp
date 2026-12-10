import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Image, ScrollView, Text } from 'react-native';
import api from '../src/api';
import TakeOrderCreate from '../src/Admin/MorePages/TakeOrderCreate';

jest.mock('../src/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock('../src/Components/AppAlert', () => ({
  Alert: { alert: jest.fn() },
}));

jest.mock('../src/utils/productImage', () => ({
  getProductImageUrl: jest.fn((product: { image_url?: string }) => product.image_url || ''),
}));

const products = [
  {
    id: 1,
    name: 'Gold Necklace',
    product_code: 'GL-001',
    status: 'Active',
    final_selling_price: 5000,
    image_url: 'https://example.test/gold-necklace.png',
  },
  {
    id: 2,
    name: 'Silver Ring',
    product_code: 'SL-002',
    status: 'Active',
    final_selling_price: 1500,
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockImplementation((path: string) => {
    if (path === '/products/mine') {
      return Promise.resolve({
        data: { products, pagination: { totalPages: 1 } },
      });
    }
    if (path === '/gold-rates/current') {
      return Promise.resolve({ data: { rates: [] } });
    }
    if (path === '/customers') return Promise.resolve({ data: [] });
    return Promise.resolve({ data: [] });
  });
});

test('orders customer details before summary and keeps navigation fixed', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <TakeOrderCreate onBack={jest.fn()} onCreated={jest.fn()} />,
    );
    await new Promise<void>(resolve => setImmediate(resolve));
  });

  try {
    const scrollView = renderer.root.findByType(ScrollView);
    expect(
      scrollView.findAllByProps({
        accessibilityLabel: 'Continue to customer details',
      }),
    ).toHaveLength(0);
    expect(
      renderer.root.findByProps({
        accessibilityLabel: 'Continue to customer details',
      }),
    ).toBeTruthy();
    expect(
      renderer.root.findByProps({
        accessibilityLabel: 'Add Silver Ring to take order',
      }),
    ).toBeTruthy();
    const addButton = renderer.root.findByProps({
      accessibilityLabel: 'Add Gold Necklace to take order',
    });
    act(() => addButton.props.onPress());

    expect(
      renderer.root.findByProps({
        accessibilityLabel: 'Added Gold Necklace to take order, quantity 1',
      }),
    ).toBeTruthy();
    expect(
      renderer.root.findAll(
        node =>
          typeof node.props.className === 'string' &&
          node.props.className.includes('w-[48%]') &&
          node.props.className.includes('border-emerald-500'),
      ).length,
    ).toBeGreaterThan(0);
    expect(
      renderer.root.findAllByType(Text).some(
        node => node.props.children === '✓ Added · 1',
      ),
    ).toBe(true);
    expect(
      renderer.root.findAllByType(Text).some(
        node => node.props.children === '✓ Added',
      ),
    ).toBe(true);

    act(() => {
      renderer.root.findByProps({
        accessibilityLabel: 'Continue to customer details',
      }).props.onPress();
    });
    expect(
      renderer.root.findAllByType(Text).some(
        node => node.props.children === 'Customer & delivery details',
      ),
    ).toBe(true);
    act(() => {
      renderer.root.findByProps({ accessibilityLabel: 'Choose state' }).props.onPress();
    });
    const stateSearch = renderer.root.findByProps({ accessibilityLabel: 'Search states' });
    act(() => stateSearch.props.onChangeText('tamil'));
    act(() => {
      renderer.root.findByProps({ accessibilityLabel: 'Select state Tamil Nadu' }).props.onPress();
    });
    expect(
      renderer.root.findAllByType(Text).some(node => node.props.children === 'Tamil Nadu'),
    ).toBe(true);
    expect(
      renderer.root.findAllByProps({ accessibilityLabel: 'Search states' }),
    ).toHaveLength(0);

    act(() => {
      renderer.root.findByProps({
        accessibilityLabel: 'Continue to order summary',
      }).props.onPress();
    });
    expect(
      renderer.root.findAllByType(Text).some(
        node => node.props.children === 'Order Summary',
      ),
    ).toBe(true);
    expect(
      renderer.root.findAllByType(Image).some(
        node =>
          node.props.accessibilityLabel === 'Gold Necklace product image' &&
          node.props.source?.uri === 'https://example.test/gold-necklace.png',
      ),
    ).toBe(true);
  } finally {
    act(() => renderer.unmount());
  }
});
