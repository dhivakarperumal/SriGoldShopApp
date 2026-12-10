import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import api from '../src/api';
import More from '../src/Admin/Screens/More';
import ProductNames from '../src/Admin/MorePages/ProductNames';

jest.mock('../src/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockResolvedValue({ data: [] });
});

test('More opens the bilingual product names screen', () => {
  const onNavigate = jest.fn();
  let renderer!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    renderer = ReactTestRenderer.create(<More onNavigate={onNavigate} />);
  });
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Manage bilingual product names' })
      .props.onPress();
  });

  expect(onNavigate).toHaveBeenCalledWith('productNames');
  act(() => renderer.unmount());
});

test('creates a bilingual product name and updates its active status', async () => {
  (api.post as jest.Mock).mockResolvedValue({
    data: {
      id: 1,
      name_en: 'Gold Necklace',
      name_ta: 'தங்க நெக்லஸ்',
      status: 'Active',
    },
  });
  (api.put as jest.Mock).mockResolvedValue({
    data: {
      id: 1,
      name_en: 'Gold Necklace',
      name_ta: 'தங்க நெக்லஸ்',
      status: 'Inactive',
    },
  });

  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<ProductNames onBack={jest.fn()} />);
  });

  expect(
    renderer.root.findAllByProps({
      accessibilityLabel: 'Product name in English',
    }),
  ).toHaveLength(0);
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Add new product name' })
      .props.onPress();
  });

  expect(
    renderer.root.findByProps({
      accessibilityLabel: 'Product name in English',
    }).props.placeholder,
  ).toBe('Add English product name');
  expect(
    renderer.root.findByProps({
      accessibilityLabel: 'Product name in Tamil',
    }).props.placeholder,
  ).toBe('தமிழ் பொருளின் பெயரைச் சேர்க்கவும்');

  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Product name in English' })
      .props.onChangeText('Gold Necklace');
  });
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Product name in Tamil' })
      .props.onChangeText('தங்க நெக்லஸ்');
  });
  await act(async () => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Add bilingual product name' })
      .props.onPress();
  });

  expect(api.post).toHaveBeenCalledWith('/product-names', {
    name_en: 'Gold Necklace',
    name_ta: 'தங்க நெக்லஸ்',
    status: 'Active',
  });
  expect(
    renderer.root.findAll(node => node.props.children === 'Gold Necklace'),
  ).not.toHaveLength(0);

  await act(async () => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Deactivate Gold Necklace' })
      .props.onPress();
  });

  expect(api.put).toHaveBeenCalledWith('/product-names/1', {
    name_en: 'Gold Necklace',
    name_ta: 'தங்க நெக்லஸ்',
    status: 'Inactive',
  });
  expect(
    renderer.root.findAll(node => node.props.children === 'Inactive'),
  ).not.toHaveLength(0);

  act(() => renderer.unmount());
});

test('searches, filters and paginates bilingual product names', async () => {
  const names = Array.from({ length: 22 }, (_, index) => ({
    id: index + 1,
    name_en: `Product ${String(index + 1).padStart(2, '0')}`,
    name_ta: `பெயர் ${index + 1}`,
    status: index === 21 ? 'Inactive' : 'Active',
  }));
  (api.get as jest.Mock).mockResolvedValue({ data: names });

  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<ProductNames onBack={jest.fn()} />);
  });

  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 01' }),
  ).not.toHaveLength(0);
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 21' }),
  ).toHaveLength(0);

  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Next product name page' })
      .props.onPress();
  });
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 21' }),
  ).not.toHaveLength(0);

  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Filter by status: All statuses' })
      .props.onPress();
  });
  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Select Inactive' })
      .props.onPress();
  });
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 22' }),
  ).not.toHaveLength(0);
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 01' }),
  ).toHaveLength(0);

  act(() => {
    renderer.root
      .findByProps({ accessibilityLabel: 'Search product names' })
      .props.onChangeText('பெயர் 22');
  });
  expect(
    renderer.root.findAllByProps({ accessibilityLabel: 'Edit Product 22' }),
  ).not.toHaveLength(0);

  act(() => renderer.unmount());
});
