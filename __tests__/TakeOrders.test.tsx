import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Image, Text } from 'react-native';
import api from '../src/api';
import TakeOrders from '../src/Admin/MorePages/TakeOrders';

jest.mock('../src/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    patch: jest.fn(),
  },
}));

jest.mock('../src/Components/AppAlert', () => ({
  Alert: { alert: jest.fn() },
}));

jest.mock('../src/utils/productImage', () => ({
  getProductImageUrl: jest.fn((item: { image_url?: string }) => item.image_url),
}));

const order = {
  id: 1,
  order_no: 'SR-TO-001',
  customer: {
    name: 'Thenuga R',
    phone: '6383493433',
    email: 'thenuga@example.test',
    address: '12 Gold Street',
    city: 'Vellore',
    pincode: '635601',
  },
  items: [
    {
      product_id: 18,
      product_name: 'Gold Necklace',
      image_url: 'https://example.test/gold-necklace.png',
      category: 'Necklaces',
      metal_type: 'Gold',
      purity: '22K',
      variant_size: 'Free Size',
      net_gold_weight: '3',
      quantity: 1,
      price: 39600,
      total_price: 39600,
    },
  ],
  order_status: 'Order Placed',
  payment_status: 'Unpaid',
  sub_total: 39600,
  gst_amount: 0,
  discount_amount: 0,
  advance_amount: 0,
  paid_amount: 0,
  balance_due: 39600,
  total_amount: 39600,
  created_at: '2026-12-10T08:07:00.000Z',
};

const getTextContent = (renderer: ReactTestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAllByType(Text)
    .map(node => {
      const { children } = node.props;
      return Array.isArray(children) ? children.join('') : String(children ?? '');
    })
    .join(' ');

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockResolvedValue({ data: [order] });
});

test('opens a take-order detail page with customer, products, totals and reference', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  const onAddOrder = jest.fn();
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <TakeOrders onBack={jest.fn()} onAddOrder={onAddOrder} onEditOrder={jest.fn()} />,
    );
    await new Promise<void>(resolve => setImmediate(resolve));
  });

  try {
    expect(renderer.root.findByProps({ accessibilityLabel: 'Total orders: 1' })).toBeTruthy();
    expect(renderer.root.findByProps({ accessibilityLabel: 'Outstanding: ₹39,600' })).toBeTruthy();
    expect(renderer.root.findByProps({ accessibilityLabel: 'Create take order' })).toBeTruthy();
    act(() => {
      renderer.root.findByProps({ accessibilityLabel: 'Create take order' }).props.onPress();
    });
    expect(onAddOrder).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.root
        .findByProps({ accessibilityLabel: 'View details for SR-TO-001' })
        .props.onPress();
    });

    const text = getTextContent(renderer);
    expect(text).toContain('Take order details');
    expect(text).toContain('Customer information');
    expect(text).toContain('Thenuga R');
    expect(text).toContain('Products (1)');
    expect(text).toContain('Gold Necklace');
    expect(text).toContain('Order summary');
    expect(text).toContain('Balance due');
    expect(text).toContain('Order reference');
    expect(text).toContain('SR-TO-001');
    expect(
      renderer.root.findAllByType(Image).some(
        node => node.props.source?.uri === 'https://example.test/gold-necklace.png',
      ),
    ).toBe(true);

    act(() => {
      renderer.root
        .findByProps({ accessibilityLabel: 'Back to all take orders' })
        .props.onPress();
    });
    expect(getTextContent(renderer)).toContain('Manage pre-orders and billing progress');
  } finally {
    act(() => renderer.unmount());
  }
});
