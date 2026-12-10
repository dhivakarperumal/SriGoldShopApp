import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import api from '../src/api';
import CodeSettings from '../src/Admin/MorePages/CodeSettings';

jest.mock('../src/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    put: jest.fn(),
  },
}));

const settings = {
  shopPrefix: 'SR',
  separator: '-',
  codes: {
    product: { prefix: 'PR', digits: 3 },
    tackOrder: { prefix: 'TO', digits: 3 },
    billing: { prefix: 'BI', digits: 3 },
    loan: { prefix: 'LN', digits: 3 },
    customer: { prefix: 'CU', digits: 3 },
    category: { prefix: 'CA', digits: 3 },
    metal: { prefix: 'MT', digits: 3 },
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockResolvedValue({ data: settings });
});

test('shows billing code inputs and preview using the shared code format', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<CodeSettings onBack={jest.fn()} />);
  });

  expect(
    renderer.root.findByProps({ accessibilityLabel: 'Product type code' }).props.value,
  ).toBe('PR');
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Toggle Billing code settings' })
      .props.onPress();
  });

  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Product type code' }),
  ).toHaveLength(0);
  expect(
    renderer.root.findByProps({ accessibilityLabel: 'Billing type code' }).props.value,
  ).toBe('BI');
  expect(
    renderer.root.findByProps({ accessibilityLabel: 'Billing number length' }).props.value,
  ).toBe('3');
  expect(
    renderer.root.findAll(node => node.props.children === 'SR-BI-001'),
  ).not.toHaveLength(0);

  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Toggle Billing code settings' })
      .props.onPress();
  });
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Billing type code' }),
  ).toHaveLength(0);

  act(() => renderer.unmount());
});
