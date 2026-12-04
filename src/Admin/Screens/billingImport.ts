export const BILL_IMPORT_HEADERS = [
  'Customer Name',
  'Customer Phone',
  'Customer Email',
  'Customer Address',
  'Product IDs (comma-separated)',
  'Payment Type',
  'Payment Method',
  'GST Rate (%)',
  'Discount Amount',
  'Exchange Items (JSON)',
];

export type BillingImportPayload = {
  customers: Array<{ name: string; phone: string; email: string; address: string }>;
  products: Array<{ product_id: number }>;
  payment_type: 'FULL_PAYMENT' | 'EXCHANGE_GOLD';
  payment_method: string;
  gst_rate: number;
  discount_amount: number;
  exchanges: Record<string, unknown>[];
};

export type BillingImportEntry = {
  rowNumber: number;
  payload: BillingImportPayload;
};

export function getBillImportRowsFromExport(rows: unknown[][]): string[][] {
  if (!rows.length) throw new Error('The billing export does not contain a Bills worksheet.');
  const headers = rows[0].map(value => String(value ?? '').trim().toLowerCase());
  const columnIndexes = new Map(headers.map((header, index) => [header, index]));
  const requiredHeaders = [
    'Payment Type',
    'Payment Method',
    'Subtotal',
    'Discount Amount',
    'GST Amount',
    'Customers JSON',
    'Products JSON',
    'Exchanges JSON',
  ];
  const missingHeaders = requiredHeaders.filter(header => !columnIndexes.has(header.toLowerCase()));
  if (missingHeaders.length) {
    throw new Error(`This workbook is not a supported billing export. Missing columns: ${missingHeaders.join(', ')}.`);
  }

  const getCell = (row: unknown[], header: string) =>
    String(row[columnIndexes.get(header.toLowerCase()) ?? -1] ?? '');
  const parseArray = (value: string, field: string, rowNumber: number): Record<string, unknown>[] => {
    if (!value.trim()) return [];
    try {
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed)) throw new Error();
      return parsed.filter((item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
      );
    } catch {
      throw new Error(`Billing export row ${rowNumber}: ${field} must contain a JSON array.`);
    }
  };
  const templateRows: string[][] = [BILL_IMPORT_HEADERS];
  const acceptedMethods = new Set(PAYMENT_METHODS.map(method => method.toLowerCase()));

  rows.slice(1).forEach((row, index) => {
    if (row.every(value => String(value ?? '').trim() === '')) return;
    const rowNumber = index + 2;
    const customers = parseArray(getCell(row, 'Customers JSON'), 'Customers JSON', rowNumber);
    const products = parseArray(getCell(row, 'Products JSON'), 'Products JSON', rowNumber);
    const exchanges = parseArray(getCell(row, 'Exchanges JSON'), 'Exchanges JSON', rowNumber);
    const customer = customers[0] ?? {};
    const productIds = products
      .map(product => product.product_id ?? product.id)
      .filter(value => value != null && String(value).trim() !== '')
      .map(String)
      .join(', ');
    const subtotal = Number(getCell(row, 'Subtotal')) || 0;
    const discount = Number(getCell(row, 'Discount Amount')) || 0;
    const gstAmount = Number(getCell(row, 'GST Amount')) || 0;
    const exchangeCredit = exchanges.reduce(
      (total, exchange) => total + (Number(exchange.credit_amount) || 0),
      0,
    );
    const taxableAmount = Math.max(0, subtotal - discount - exchangeCredit);
    const gstRate = taxableAmount > 0
      ? String(Math.round((gstAmount / taxableAmount) * 10000) / 100)
      : '0';
    const paymentMethodText = getCell(row, 'Payment Method').trim();
    const paymentMethod = acceptedMethods.has(paymentMethodText.toLowerCase())
      ? paymentMethodText
      : 'Cash';

    templateRows.push([
      String(customer.name ?? ''),
      String(customer.phone ?? ''),
      String(customer.email ?? ''),
      String(customer.address ?? ''),
      productIds,
      getCell(row, 'Payment Type') || 'FULL_PAYMENT',
      paymentMethod,
      gstRate,
      getCell(row, 'Discount Amount') || '0',
      JSON.stringify(exchanges),
    ]);
  });

  return templateRows;
}

type CatalogProduct = {
  id: string | number;
  status?: string;
};

const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Other'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getBillImportEntries(
  rows: string[][],
  catalogProducts: CatalogProduct[],
): BillingImportEntry[] {
  if (!rows.length) throw new Error('The Excel template is empty.');
  const headers = rows[0].map(value => String(value || '').trim().toLowerCase());
  const columnIndexes = new Map(headers.map((header, index) => [header, index]));
  const missingHeaders = BILL_IMPORT_HEADERS.slice(0, 5)
    .filter(header => !columnIndexes.has(header.toLowerCase()));
  if (missingHeaders.length) {
    throw new Error(`Use the billing import template. Missing columns: ${missingHeaders.join(', ')}.`);
  }

  const activeProductIds = new Set(
    catalogProducts.filter(product => product.status === 'Active').map(product => String(product.id)),
  );
  const entries: BillingImportEntry[] = [];
  const errors: string[] = [];

  rows.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    if (row.every(value => String(value ?? '').trim() === '')) return;
    const getValue = (header: string) => row[columnIndexes.get(header.toLowerCase()) ?? -1] ?? '';
    const name = String(getValue('Customer Name')).trim();
    const phone = String(getValue('Customer Phone')).trim();
    const email = String(getValue('Customer Email')).trim();
    const address = String(getValue('Customer Address')).trim();
    const productIds = String(getValue('Product IDs (comma-separated)'))
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    const paymentTypeText = String(getValue('Payment Type') || 'FULL_PAYMENT')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const paymentType = paymentTypeText === 'EXCHANGE_GOLD' || paymentTypeText === 'EXCHANGEGOLD'
      ? 'EXCHANGE_GOLD'
      : paymentTypeText === 'FULL_PAYMENT' || paymentTypeText === 'FULLPAYMENT'
        ? 'FULL_PAYMENT'
        : '';
    const paymentMethodText = String(getValue('Payment Method') || 'Cash').trim().toLowerCase();
    const paymentMethod = PAYMENT_METHODS.find(method => method.toLowerCase() === paymentMethodText) || '';
    const invalidProductIds = productIds.filter(id => !/^\d+$/.test(id) || !activeProductIds.has(id));
    const gstText = String(getValue('GST Rate (%)')).trim();
    const discountText = String(getValue('Discount Amount')).trim();
    const gstRate = gstText ? Number(gstText) : 0;
    const discountAmount = discountText ? Number(discountText) : 0;
    let exchanges: unknown = [];
    const exchangesText = String(getValue('Exchange Items (JSON)') || '').trim();

    if (exchangesText) {
      try {
        exchanges = JSON.parse(exchangesText) as unknown;
      } catch {
        errors.push(`Row ${rowNumber}: Exchange Items must contain valid JSON.`);
        return;
      }
    }

    if (!name || !phone) errors.push(`Row ${rowNumber}: Customer Name and Customer Phone are required.`);
    if (name.length > 150 || phone.length > 32 || email.length > 254 || address.length > 500) {
      errors.push(`Row ${rowNumber}: Customer details exceed the allowed field lengths.`);
    }
    if (email && !EMAIL_PATTERN.test(email)) errors.push(`Row ${rowNumber}: Customer Email is invalid.`);
    if (productIds.length === 0 || productIds.length > 100) {
      errors.push(`Row ${rowNumber}: Enter between 1 and 100 active Product IDs.`);
    } else if (invalidProductIds.length) {
      errors.push(`Row ${rowNumber}: Invalid or inactive Product IDs: ${invalidProductIds.join(', ')}.`);
    }
    if (!paymentType) errors.push(`Row ${rowNumber}: Payment Type must be FULL_PAYMENT or EXCHANGE_GOLD.`);
    if (!paymentMethod) errors.push(`Row ${rowNumber}: Payment Method must be ${PAYMENT_METHODS.join(', ')}.`);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      errors.push(`Row ${rowNumber}: GST Rate must be between 0 and 100.`);
    }
    if (!Number.isFinite(discountAmount) || discountAmount < 0) {
      errors.push(`Row ${rowNumber}: Discount Amount must be zero or more.`);
    }
    if (!Array.isArray(exchanges)) errors.push(`Row ${rowNumber}: Exchange Items must be a JSON array.`);
    if (paymentType === 'EXCHANGE_GOLD' && (!Array.isArray(exchanges) || exchanges.length === 0)) {
      errors.push(`Row ${rowNumber}: EXCHANGE_GOLD requires Exchange Items JSON.`);
    }
    if (paymentType === 'FULL_PAYMENT' && Array.isArray(exchanges) && exchanges.length > 0) {
      errors.push(`Row ${rowNumber}: Exchange Items require EXCHANGE_GOLD payment type.`);
    }

    const hasInvalidValue =
      !name
      || !phone
      || name.length > 150
      || phone.length > 32
      || email.length > 254
      || address.length > 500
      || Boolean(email && !EMAIL_PATTERN.test(email))
      || !paymentType
      || !paymentMethod
      || invalidProductIds.length > 0
      || productIds.length === 0
      || productIds.length > 100
      || !Number.isFinite(gstRate)
      || gstRate < 0
      || gstRate > 100
      || !Number.isFinite(discountAmount)
      || discountAmount < 0
      || !Array.isArray(exchanges)
      || (paymentType === 'EXCHANGE_GOLD' && exchanges.length === 0)
      || (paymentType === 'FULL_PAYMENT' && exchanges.length > 0);
    if (hasInvalidValue) return;

    entries.push({
      rowNumber,
      payload: {
        customers: [{ name, phone, email, address }],
        products: productIds.map(productId => ({ product_id: Number(productId) })),
        payment_type: paymentType,
        payment_method: paymentMethod,
        gst_rate: gstRate,
        discount_amount: discountAmount,
        exchanges: exchanges as Record<string, unknown>[],
      },
    });
  });

  if (errors.length) {
    throw new Error(
      `Fix these Excel rows before importing:\n${errors.slice(0, 8).join('\n')}${errors.length > 8 ? `\nAnd ${errors.length - 8} more issue(s).` : ''}`,
    );
  }
  if (!entries.length) throw new Error('No bill rows with customer and product details were found.');
  return entries;
}
