import { BILL_IMPORT_HEADERS, getBillImportEntries } from './billingImport';

describe('getBillImportEntries', () => {
  it('validates the template and builds new-bill payloads using active catalog products', () => {
    const rows = [
      BILL_IMPORT_HEADERS,
      ['Customer One', '9876543210', 'one@example.com', 'Main Street', '12, 14', 'Full Payment', 'UPI', '3', '50', ''],
    ];

    expect(getBillImportEntries(rows, [
      { id: 12, status: 'Active' },
      { id: 14, status: 'Active' },
    ])).toEqual([{
      rowNumber: 2,
      payload: {
        customers: [{
          name: 'Customer One',
          phone: '9876543210',
          email: 'one@example.com',
          address: 'Main Street',
        }],
        products: [{ product_id: 12 }, { product_id: 14 }],
        payment_type: 'FULL_PAYMENT',
        payment_method: 'UPI',
        gst_rate: 3,
        discount_amount: 50,
        exchanges: [],
      },
    }]);
  });

  it('rejects missing template columns and inactive product IDs', () => {
    expect(() => getBillImportEntries([['Customer Name']], [])).toThrow(/Missing columns/);
    expect(() => getBillImportEntries([
      BILL_IMPORT_HEADERS,
      ['Customer One', '9876543210', '', '', '21'],
    ], [{ id: 21, status: 'Inactive' }])).toThrow(/Invalid or inactive Product IDs/);
  });
});
