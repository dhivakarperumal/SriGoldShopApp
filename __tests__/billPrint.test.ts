import { createBillPrintHtml } from '../src/Admin/Screens/billPrint';
import { DEFAULT_RECEIPT_SETTINGS } from '../src/Admin/MorePages/receiptSettings';

test('prints the web receipt layout, item details, and payment totals', () => {
  const html = createBillPrintHtml(
    {
      id: 7,
      invoice_no: 'INV-7',
      created_at: '2026-10-19T10:00:00.000Z',
      payment_type: 'FULL_PAYMENT',
      payment_method: 'Cash',
      customers: [{ name: 'Customer', phone: '1234567890' }],
      products: [
        {
          product_name: '<Gold Necklace>',
          quantity: 2,
          category: 'Necklace',
          metal_type: 'Gold',
          purity: '22K / 916',
          making_charge_type: 'Percentage',
          making_charge: 5,
          gross_weight: 2,
          stone_weight: 0.1,
          net_gold_weight: 1.9,
          wastage_type: 'Grams',
          wastage: 0.02,
          rate_per_gram: 6000,
          price: 12500,
        },
      ],
      exchanges: [
        {
          product_name: 'Old Gold',
          category: 'Exchange',
          metal_type: 'Gold',
          purity: '22K / 916',
          weight: 1.2,
          wastage_weight: 0.2,
          rate_per_unit: 5000,
          credit_amount: 5000,
        },
      ],
      sub_total: 25000,
      discount_amount: 500,
      gst_amount: 0,
      total_amount: 19500,
      paid_amount: 19500,
      balance_due: 0,
    },
    DEFAULT_RECEIPT_SETTINGS,
    '',
  );

  expect(html).toContain('<div class="invoice-title">INVOICE</div>');
  expect(html).toContain('<th>S.No.</th><th>DESCRIPTION OF GOODS</th><th>RATE</th><th>QTY</th><th>AMOUNT</th>');
  expect(html).toContain('Bill No. INV-7');
  expect(html).toContain('Party Name:</span><strong>Customer</strong>');
  expect(html).toContain('&lt;Gold Necklace&gt;</strong>');
  expect(html).toContain('Necklace · Gold · 22K / 916 · Gross 2 g · Stone 0.1 g · Net 1.9 g · Making 5% · Wastage 0.02 g');
  expect(html).toContain('<td>₹6,000 / gram</td>\n        <td>2</td>');
  expect(html).toContain('Old Gold');
  expect(html).toContain('<span>Exchange Amount</span><strong>−₹5,000</strong>');
  expect(html).toContain('<div class="paid-stamp"><strong>PAID</strong><span>PAID IN FULL</span></div>');
  expect(html).toContain('Cash</strong>');
  expect(html).toContain('<span>Paid</span><strong>₹19,500</strong>');
  expect(html).toContain('<span>Balance Due</span><strong>₹0</strong>');
});

test('uses the bill total as paid when payment totals are not provided', () => {
  const html = createBillPrintHtml(
    { id: 8, total_amount: 1234 },
    DEFAULT_RECEIPT_SETTINGS,
    '',
  );

  expect(html).toContain('<span>Paid</span><strong>₹1,234</strong>');
  expect(html).toContain('<span>Balance Due</span><strong>₹0</strong>');
  expect(html).toContain('<span>PAID IN FULL</span>');
});

test('omits the paid stamp when a balance remains', () => {
  const html = createBillPrintHtml(
    { id: 9, total_amount: 1234, paid_amount: 100, balance_due: 1134 },
    DEFAULT_RECEIPT_SETTINGS,
    '',
  );

  expect(html).not.toContain('class="paid-stamp"');
});

test('uses the bundled Sri Golds logo for default receipts and keeps custom logos', () => {
  const bundledLogo = 'file:///app/sri-golds-logo.png';
  const defaultHtml = createBillPrintHtml(
    { id: 10 },
    DEFAULT_RECEIPT_SETTINGS,
    '',
    bundledLogo,
  );
  expect(defaultHtml).toContain(`<img class="logo" src="${bundledLogo}"`);
  expect(defaultHtml).toContain(`<img class="watermark" src="${bundledLogo}"`);

  const customHtml = createBillPrintHtml(
    { id: 11 },
    { ...DEFAULT_RECEIPT_SETTINGS, logoUrl: 'https://cdn.example.com/custom.png' },
    '',
    bundledLogo,
  );
  expect(customHtml).toContain('src="https://cdn.example.com/custom.png"');
  expect(customHtml).not.toContain(bundledLogo);
});
