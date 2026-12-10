import { createBillPrintHtml } from '../src/Admin/Screens/billPrint';
import { DEFAULT_RECEIPT_SETTINGS } from '../src/Admin/MorePages/receiptSettings';

test('prints the web billing item breakdown and payment totals', () => {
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
      paid_amount: 10000,
      balance_due: 9500,
    },
    DEFAULT_RECEIPT_SETTINGS,
    '',
  );

  expect(html).toContain('<th>Qty</th>');
  expect(html).toContain('<th>Metal</th>');
  expect(html).toContain('<th>Gross weight</th>');
  expect(html).toContain('<th>Stone weight</th>');
  expect(html).toContain('&lt;Gold Necklace&gt;</td>\n        <td>2</td>');
  expect(html).toContain('<td>0.100 g</td>');
  expect(html).toContain('<td>0.020 g</td>');
  expect(html).toContain('<td>Old Gold</td>\n        <td>1</td>');
  expect(html).toContain('<span>Exchange Amount</span><strong>−₹5,000.00</strong>');
  expect(html).toContain('Payment Method: Cash');
  expect(html).toContain('<span>Paid</span><strong>₹10,000.00</strong>');
  expect(html).toContain('<span>Balance Due</span><strong>₹9,500.00</strong>');
});

test('uses the bill total as paid when payment totals are not provided', () => {
  const html = createBillPrintHtml(
    { id: 8, total_amount: 1234 },
    DEFAULT_RECEIPT_SETTINGS,
    '',
  );

  expect(html).toContain('<span>Paid</span><strong>₹1,234.00</strong>');
  expect(html).toContain('<span>Balance Due</span><strong>₹0.00</strong>');
});
