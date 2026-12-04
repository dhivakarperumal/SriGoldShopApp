import {
  BILL_IMPORT_HEADERS,
  getBillImportEntries,
  getBillImportRowsFromExport,
} from './billingImport';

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

  it('converts an exported Bills worksheet into import-template rows', () => {
    const exportedRows = [
      [
        'Bill ID', 'Invoice No', 'Payment Type', 'Payment Method', 'Subtotal', 'Discount Amount',
        'GST Amount', 'Customers JSON', 'Products JSON', 'Exchanges JSON',
      ],
      [
        '1', 'BILL-1', 'FULL_PAYMENT', 'UPI', '1000', '50', '95',
        JSON.stringify([{ name: 'Customer One', phone: '9876543210', email: 'one@example.com', address: 'Main Street' }]),
        JSON.stringify([{ product_id: 12 }]),
        '[]',
      ],
    ];

    const rows = getBillImportRowsFromExport(exportedRows);
    expect(rows[0]).toEqual(BILL_IMPORT_HEADERS);
    expect(getBillImportEntries(rows, [{ id: 12, status: 'Active' }])[0].payload).toMatchObject({
      customers: [{ name: 'Customer One', phone: '9876543210' }],
      products: [{ product_id: 12 }],
      payment_type: 'FULL_PAYMENT',
      payment_method: 'UPI',
      gst_rate: 10,
      discount_amount: 50,
    });
  });
});
