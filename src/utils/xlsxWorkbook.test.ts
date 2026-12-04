import {
  base64ToBytes,
  bytesToBase64,
  createXlsxBytes,
  readXlsxRows,
} from './xlsxWorkbook';

describe('xlsxWorkbook', () => {
  it('creates and reads a named sheet with sparse, numeric and escaped cells', () => {
    const bytes = createXlsxBytes([
      { name: 'Bills', rows: [['Invoice', 'Total'], ['INV-1', 1234.5]] },
      {
        name: 'Bill Import Template',
        rows: [['Customer Name', 'Product IDs'], ['A & B', '5, 6']],
      },
    ]);

    expect(readXlsxRows(bytes, 'Bill Import Template')).toEqual([
      ['Customer Name', 'Product IDs'],
      ['A & B', '5, 6'],
    ]);
    expect(readXlsxRows(bytes, 'Bills')).toEqual([
      ['Invoice', 'Total'],
      ['INV-1', '1234.5'],
    ]);
  });

  it('round-trips workbook bytes through base64 for native file storage', () => {
    const bytes = createXlsxBytes([{ name: 'Data', rows: [['value'], ['₹12']] }]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});
