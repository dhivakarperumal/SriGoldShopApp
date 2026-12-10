import {
  DEFAULT_RECEIPT_SETTINGS,
  type ReceiptSettingsData,
} from '../MorePages/receiptSettings';

type BillRecord = Record<string, unknown>;

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown): string =>
  `₹${getNumber(value).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

const toRecords = (value: unknown): BillRecord[] => {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is BillRecord =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    );
  }
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    return toRecords(JSON.parse(value) as unknown);
  } catch {
    return [];
  }
};

const getText = (record: BillRecord, ...keys: string[]): string => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number') {
      return String(value);
    }
  }
  return '';
};

const getFirstValue = (record: BillRecord, ...keys: string[]): unknown => {
  for (const key of keys) {
    const value = record[key];
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return undefined;
};

const formatWeight = (value: unknown, unit: string): string => {
  if (value === undefined) return '—';
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? `${parsed.toFixed(3).replace(/\.?0+$/, '')} ${unit}`
    : escapeHtml(value);
};

const resolveLogoUrl = (logoUrl: string, apiBaseUrl: string): string => {
  if (!logoUrl || /^(data:|https?:|file:)/i.test(logoUrl)) return logoUrl;
  const origin = apiBaseUrl.replace(/\/api\/?$/i, '');
  return `${origin}/${logoUrl.replace(/^\/+/, '')}`;
};

const formatDate = (value: unknown): string => {
  const date = value ? new Date(String(value)) : new Date();
  return Number.isNaN(date.getTime())
    ? new Date().toLocaleDateString('en-IN')
    : date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
};

export function createBillPrintHtml(
  bill: BillRecord,
  settings: ReceiptSettingsData,
  apiBaseUrl: string,
  bundledLogoUrl = '',
): string {
  const products = toRecords(bill.products).map(product => {
    const nestedProduct =
      typeof product.product === 'object' && product.product !== null
        ? (product.product as BillRecord)
        : {};
    return { ...nestedProduct, ...product };
  });
  const exchanges = toRecords(bill.exchanges);
  const customers = toRecords(bill.customers);
  const customer = customers[0] ?? {};
  const productSubtotal = products.reduce(
    (sum, product) =>
      sum + getNumber(product.price ?? product.offer_price) * Math.max(1, getNumber(product.quantity) || 1),
    0,
  );
  const exchangeCredit = exchanges.reduce((sum, exchange) => {
    const credit = getNumber(exchange.credit_amount);
    if (credit) return sum + credit;
    const netWeight = Math.max(
      0,
      getNumber(exchange.weight) - getNumber(exchange.wastage_weight),
    );
    return sum + netWeight * getNumber(exchange.rate_per_unit ?? exchange.rate_per_gram);
  }, 0);
  const subtotal = getNumber(bill.sub_total) || productSubtotal;
  const discount = getNumber(bill.discount_amount);
  const gst = getNumber(bill.gst_amount);
  const total =
    bill.total_amount == null
      ? Math.max(0, subtotal - discount - exchangeCredit + gst)
      : getNumber(bill.total_amount);
  const paidAmount =
    bill.paid_amount == null ? total : getNumber(bill.paid_amount);
  const balanceDue =
    bill.balance_due == null
      ? Math.max(0, total - paidAmount)
      : getNumber(bill.balance_due);
  const paymentType =
    String(bill.payment_type ?? '').toUpperCase() === 'EXCHANGE_GOLD'
      ? 'Exchange Gold'
      : 'Full Payment';
  const paymentMethod = getText(bill, 'payment_method') || 'Not specified';
  const usesDefaultLogo =
    !settings.logoUrl.trim() ||
    settings.logoUrl === DEFAULT_RECEIPT_SETTINGS.logoUrl;
  const logoUrl =
    usesDefaultLogo && bundledLogoUrl
      ? bundledLogoUrl
      : resolveLogoUrl(settings.logoUrl, apiBaseUrl);
  const invoiceNumber =
    getText(bill, 'invoice_no', 'invoice_number') || `BILL-${bill.id ?? 'NEW'}`;
  const itemRows = [
    ...products.map((product, index) => {
      const quantity = Math.max(1, getNumber(product.quantity) || 1);
      const weight = getFirstValue(product, 'weight', 'gross_weight');
      const stoneWeight = getFirstValue(product, 'stone_weight');
      const savedNetWeight = getFirstValue(product, 'net_weight', 'net_gold_weight');
      const savedWastageWeight = getFirstValue(product, 'wastage_weight');
      const netWeight =
        savedNetWeight ??
        (weight !== undefined
          ? Math.max(0, getNumber(weight) - getNumber(stoneWeight))
          : undefined);
      const wastage = getFirstValue(product, 'wastage', 'wastage_percentage');
      const wastageText =
        savedWastageWeight !== undefined
          ? formatWeight(savedWastageWeight, 'g')
          : wastage === undefined
            ? '—'
            : String(product.wastage_type ?? '').toLowerCase() === 'grams'
              ? formatWeight(wastage, 'g')
              : `${escapeHtml(wastage)}%`;
      const makingCharge = getFirstValue(
        product,
        'making_charge',
        'making_charges',
        'making_charge_value',
        'making_charge_percentage',
        'making_percentage',
      );
      const makingChargeType = String(product.making_charge_type ?? '').toLowerCase();
      const makingChargeText =
        makingCharge === undefined
          ? '—'
          : makingChargeType === 'percentage' ||
              (makingChargeType === '' &&
                (product.making_charge_percentage != null ||
                  product.making_percentage != null))
            ? `${escapeHtml(makingCharge)}%`
            : formatCurrency(makingCharge);
      const rateValue = getFirstValue(
        product,
        'rate_per_gram',
        'gold_rate_per_gram',
        'rate_per_unit',
      );
      const rate = getNumber(rateValue);
      const rateUnit = getText(product, 'rate_unit') || 'gram';
      const weightUnit = rateUnit.toLowerCase() === 'carat' ? 'ct' : 'g';
      const amount =
        getNumber(product.price ?? product.offer_price) * quantity;
      const description = [
        [getText(product, 'category'), getText(product, 'metal_type', 'metal'), getText(product, 'purity')]
          .filter(Boolean)
          .map(escapeHtml)
          .join(' · '),
        weight !== undefined ? `Gross ${formatWeight(weight, weightUnit)}` : '',
        stoneWeight !== undefined ? `Stone ${formatWeight(stoneWeight, weightUnit)}` : '',
        netWeight !== undefined ? `Net ${formatWeight(netWeight, weightUnit)}` : '',
        makingCharge !== undefined ? `Making ${makingChargeText}` : '',
        wastageText !== '—' ? `Wastage ${wastageText}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr>
        <td>${index + 1}</td>
        <td class="description">
          <strong>${escapeHtml(getText(product, 'product_name', 'name'))}</strong>
          <small>${description}</small>
        </td>
        <td>${rateValue !== undefined ? `${formatCurrency(rate)} / ${escapeHtml(rateUnit)}` : '—'}</td>
        <td>${quantity}</td>
        <td class="amount">${formatCurrency(amount)}</td>
      </tr>`;
    }),
    ...exchanges.map((exchange, index) => {
      const weight = getNumber(exchange.weight);
      const wastage = getNumber(exchange.wastage_weight);
      const netWeight = Math.max(0, weight - wastage);
      const rate = getNumber(exchange.rate_per_unit ?? exchange.rate_per_gram);
      const rateUnit = getText(exchange, 'rate_unit') || 'gram';
      const amount =
        getNumber(exchange.credit_amount) || netWeight * rate;
      const description = [
        [getText(exchange, 'category'), getText(exchange, 'metal_type'), getText(exchange, 'purity')]
          .filter(Boolean)
          .map(escapeHtml)
          .join(' · '),
        `Gross ${formatWeight(weight, 'g')}`,
        `Net ${formatWeight(netWeight, 'g')}`,
        `Wastage ${formatWeight(wastage, 'g')}`,
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr class="exchange">
        <td>${products.length + index + 1}</td>
        <td class="description">
          <strong>${escapeHtml(getText(exchange, 'product_name', 'metal_type') || 'Exchange item')}</strong>
          <small>${description}</small>
        </td>
        <td>${rate ? `${formatCurrency(rate)} / ${escapeHtml(rateUnit)}` : '—'}</td>
        <td>1</td>
        <td class="amount">−${formatCurrency(amount)}</td>
      </tr>`;
    }),
  ].join('');
  const logo = logoUrl
    ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="" />`
    : '';
  const extraTotals = [
    discount ? `<div><span>Discount</span><strong>−${formatCurrency(discount)}</strong></div>` : '',
    exchangeCredit
      ? `<div><span>Exchange Amount</span><strong>−${formatCurrency(exchangeCredit)}</strong></div>`
      : '',
  ].join('');

  return `<!doctype html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #153957; font: 11px Arial, Helvetica, sans-serif; }
  .receipt { position: relative; isolation: isolate; overflow: hidden; min-height: 260mm; border: 1px solid #60a5fa; padding: 28px; }
  .watermark { position: absolute; z-index: 0; top: 34%; left: 50%; width: 270px; max-height: 270px; object-fit: contain; transform: translateX(-50%); opacity: .055; }
  .content { position: relative; z-index: 1; }
  .header { display: flex; align-items: center; gap: 18px; padding-bottom: 20px; border-bottom: 1px solid #bfdbfe; }
  .logo { flex: 0 0 105px; max-width: 105px; max-height: 76px; object-fit: contain; }
  .shop-info { min-width: 0; flex: 1; }
  h1 { margin: 0 0 6px; color: #153957; font-size: 19px; }
  .shop-meta { color: #475569; font-size: 9px; line-height: 1.45; }
  .bill-number { color: #c2410c; font-size: 12px; font-weight: bold; text-align: right; }
  .invoice-title { width: max-content; margin: 10px auto 12px; padding: 6px 20px; border: 1px solid #1683db; border-radius: 3px; font-size: 13px; font-weight: bold; letter-spacing: 1px; }
  .payment-meta { display: grid; grid-template-columns: 1fr 1fr 1.25fr 1fr; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px dashed #94a3b8; color: #64748b; }
  .payment-meta strong { color: #153957; }
  .payment-meta .right { text-align: right; }
  .section-title { margin: 16px 0 5px; font-size: 11px; font-weight: 800; letter-spacing: 1.4px; }
  .party-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 7px 0; border-bottom: 1px dashed #bfdbfe; }
  .party-row.single { grid-template-columns: 1fr; }
  .party-field { display: flex; gap: 12px; }
  .party-field span { flex: 0 0 65px; color: #64748b; }
  .party-field strong { color: #153957; overflow-wrap: anywhere; }
  table { width: 100%; margin-top: 16px; border-collapse: collapse; table-layout: fixed; font-size: 10px; }
  th { padding: 8px 6px; background: #153f5e; color: white; text-align: left; font-size: 9px; }
  td { padding: 8px 6px; border: 1px solid #bfdbfe; vertical-align: top; overflow-wrap: anywhere; }
  th:first-child, td:first-child { width: 5%; text-align: center; }
  th:nth-child(2), td:nth-child(2) { width: 49%; }
  th:nth-child(3), td:nth-child(3) { width: 22%; text-align: right; }
  th:nth-child(4), td:nth-child(4) { width: 6%; text-align: center; }
  th:last-child, td:last-child { width: 18%; text-align: right; }
  .description small { display: block; margin-top: 3px; color: #475569; font-size: 9px; line-height: 1.35; }
  .exchange .description strong { color: #9a3412; }
  .totals-wrap { display: flex; align-items: center; gap: 24px; margin-top: 16px; }
  .paid-stamp { flex: 0 0 155px; padding: 14px 8px; transform: rotate(-8deg); border: 2px solid #0369a1; color: #0369a1; text-align: center; }
  .paid-stamp strong { display: block; font-size: 14px; letter-spacing: 1px; }
  .paid-stamp span { display: block; margin-top: 4px; font-size: 9px; font-weight: bold; }
  .totals { flex: 1; font-size: 11px; }
  .totals div { display: flex; justify-content: space-between; padding: 5px 0; }
  .grand-total { margin-top: 4px; border-top: 2px solid #1683db; border-bottom: 1px solid #bfdbfe; font-size: 16px; font-weight: bold; }
  .balance-due { font-weight: bold; }
  .footer { margin-top: 18px; padding-top: 14px; border-top: 1px solid #bfdbfe; color: #153957; text-align: center; font-size: 9px; font-weight: bold; }
  @media screen { body { max-width: 850px; margin: 16px auto; } }
</style></head>
<body>
  <main class="receipt">
    ${logo ? `<img class="watermark" src="${escapeHtml(logoUrl)}" alt="" />` : ''}
    <div class="content">
      <header class="header">
        ${logo}
        <div class="shop-info">
          <h1>${escapeHtml(settings.shopName || 'Sri Golds')}</h1>
          <div class="shop-meta">
            ${settings.address ? `${escapeHtml(settings.address)}<br />` : ''}
            ${settings.gstNumber ? `GSTIN: ${escapeHtml(settings.gstNumber)}<br />` : ''}
            ${[settings.phone, settings.email].filter(Boolean).map(escapeHtml).join(' · ')}
          </div>
        </div>
        <div class="bill-number">Bill No. ${escapeHtml(invoiceNumber)}</div>
      </header>
      <div class="invoice-title">INVOICE</div>
      <section class="payment-meta">
        <span>Payment</span>
        <strong>${escapeHtml(paymentType)}</strong>
        <span>Payment Method</span>
        <strong class="right">${escapeHtml(paymentMethod)}</strong>
      </section>
      <section>
        <h2 class="section-title">PARTY DETAILS</h2>
        <div class="party-row">
          <div class="party-field"><span>Date:</span><strong>${escapeHtml(formatDate(bill.created_at))}</strong></div>
          <div class="party-field"><span>Cell:</span><strong>${escapeHtml(getText(customer, 'phone', 'mobile'))}</strong></div>
        </div>
        <div class="party-row single">
          <div class="party-field"><span>Party Name:</span><strong>${escapeHtml(getText(customer, 'name', 'full_name'))}</strong></div>
        </div>
        <div class="party-row single">
          <div class="party-field"><span>Party Address:</span><strong>${escapeHtml(getText(customer, 'address'))}</strong></div>
        </div>
        ${customer.email ? `<div class="party-row single"><div class="party-field"><span>Party Mail ID:</span><strong>${escapeHtml(customer.email)}</strong></div></div>` : ''}
      </section>
      <table><thead><tr>
        <th>S.No.</th><th>DESCRIPTION OF GOODS</th><th>RATE</th><th>QTY</th><th>AMOUNT</th>
      </tr></thead><tbody>${itemRows}</tbody></table>
      <section class="totals-wrap">
        ${paidAmount > 0 && balanceDue <= 0 ? '<div class="paid-stamp"><strong>PAID</strong><span>PAID IN FULL</span></div>' : ''}
        <div class="totals">
          <div><span>Sub-Total</span><strong>${formatCurrency(subtotal)}</strong></div>
          ${extraTotals}
          <div><span>GST</span><strong>${formatCurrency(gst)}</strong></div>
          <div class="grand-total"><span>Total</span><strong>${formatCurrency(total)}</strong></div>
          <div><span>Paid</span><strong>${formatCurrency(paidAmount)}</strong></div>
          <div class="balance-due"><span>Balance Due</span><strong>${formatCurrency(balanceDue)}</strong></div>
        </div>
      </section>
      ${settings.footerMessage ? `<footer class="footer">${escapeHtml(settings.footerMessage)}</footer>` : ''}
    </div>
  </main>
</body></html>`;
}
