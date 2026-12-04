import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateSafe, shortId } from './orderUtils';

function fmtAmt(val) {
  const num = Number(val || 0);
  return `Rs. ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function normalizeAddressLines(addr = {}, fallbackName = '', fallbackPhone = '') {
  const lines = [];
  const name = addr.name || fallbackName;
  if (name) lines.push(name);
  const street =
    addr.address ||
    [addr.address_line1, addr.address_line2, addr.house_number, addr.street].filter(Boolean).join(', ');
  if (street) lines.push(street);
  const cityState = [addr.city, addr.state].filter(Boolean).join(', ');
  const pin = addr.zip || addr.pin_code || addr.pincode || '';
  const loc = [cityState, pin].filter(Boolean).join(' - ');
  if (loc) lines.push(loc);
  if (addr.country) lines.push(addr.country);
  const phone = addr.phone || fallbackPhone;
  if (phone) lines.push(`Phone: ${phone}`);
  return lines;
}

export function buildInvoiceFromOrder(order, storeSettings = {}) {
  const shipping = order?.shipping_address || order?.shipping_details || {};
  const items = Array.isArray(order?.order_items) && order.order_items.length > 0
    ? order.order_items
    : Array.isArray(order?.items)
    ? order.items
    : [];

  const subtotal = Number(order?.subtotal ?? order?.sub_total ?? order?.total_amount ?? order?.total ?? 0);
  const discount = Number(order?.discount ?? order?.discount_amount ?? 0);
  const shippingCharges = Number(order?.shipping_cost ?? order?.shipping ?? 0);
  const total = Number(order?.total ?? Math.max(0, subtotal - discount + shippingCharges));

  const gstin = storeSettings?.gstin || '';
  const businessState = (storeSettings?.business_state || 'Bihar').trim().toLowerCase();
  const shipState = (shipping?.state || '').trim().toLowerCase();
  const gstRate = Number(storeSettings?.gst_rate_percent ?? 12);

  let tax = Number(order?.tax ?? 0);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let taxMode = 'bill_of_supply';

  if (gstin) {
    if (tax <= 0 && gstRate > 0) {
      const taxableBase = Math.max(0, total - shippingCharges);
      tax = Number(((taxableBase * gstRate) / (100 + gstRate)).toFixed(2));
    }
    if (shipState && businessState && shipState !== businessState) {
      taxMode = 'igst';
      igst = tax;
    } else {
      taxMode = 'cgst_sgst';
      cgst = Number((tax / 2).toFixed(2));
      sgst = Number((tax - cgst).toFixed(2));
    }
  }

  return {
    invoice_number: `INV-${shortId(order?.id)}`,
    order_id: order?.id || '',
    invoice_date: order?.created_at || new Date().toISOString(),
    customer_name: order?.customer_name || shipping.name || 'Customer',
    customer_email: order?.customer_email || shipping.email || '',
    customer_phone: order?.customer_phone || shipping.phone || '',
    billing_address: order?.billing_address || shipping,
    shipping_address: shipping,
    gst_number: gstin,
    fssai_number: storeSettings?.fssai_number || '',
    hsn_code: storeSettings?.default_hsn || '20019000',
    tax_mode: taxMode,
    cgst_amount: cgst,
    sgst_amount: sgst,
    igst_amount: igst,
    subtotal,
    discount,
    shipping_charges: shippingCharges,
    tax,
    grand_total: total,
    product_details: items.map((item) => {
      const qty = Number(item.quantity || 1);
      const unitPrice = Number(item.unit_price ?? item.price ?? 0);
      const lineTotal = Number(item.total_price ?? item.final_price ?? item.total ?? unitPrice * qty);
      return {
        name: item.product_name || item.name || item.title || 'Item',
        sku: item.sku || '',
        variant: item.weight_label || item.weight || item.variant || '',
        quantity: qty,
        unit_price: unitPrice,
        discount: Number(item.discount || 0),
        final_price: lineTotal,
      };
    }),
  };
}

function drawInvoicePage(doc, inv, storeSettings = {}) {
  const storeName = (storeSettings?.store_name || 'SWADYUM').toUpperCase();
  const tagline = storeSettings?.tagline || 'Authentic Bihari Pickles';
  const gstin = inv.gst_number || storeSettings?.gstin || '';
  const fssai = inv.fssai_number || storeSettings?.fssai_number || '';
  const hsn = inv.hsn_code || storeSettings?.default_hsn || '20019000';
  const businessState = storeSettings?.business_state || 'Bihar';
  const isTaxInvoice = Boolean(gstin && String(gstin).trim().length > 0);
  const docTitle = isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY';

  // Top Header Band
  doc.setFillColor(10, 90, 50);
  doc.rect(0, 0, 210, 8, 'F');

  doc.setTextColor(17, 32, 24);
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text(storeName, 14, 22);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(82, 100, 90);
  doc.text(tagline, 14, 28);

  let leftMetaY = 34;
  if (gstin) {
    doc.text(`GSTIN: ${gstin}`, 14, leftMetaY);
    leftMetaY += 5;
  }
  if (fssai) {
    doc.text(`FSSAI Lic. No: ${fssai}`, 14, leftMetaY);
    leftMetaY += 5;
  }
  doc.text(`Origin State: ${businessState} | HSN: ${hsn}`, 14, leftMetaY);

  // Right Document Meta
  doc.setTextColor(10, 90, 50);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(docTitle, 196, 22, { align: 'right' });

  doc.setTextColor(17, 32, 24);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Invoice #: ${inv.invoice_number || '—'}`, 196, 30, { align: 'right' });
  doc.text(`Order #: ${shortId(inv.order_id) || '—'}`, 196, 35.5, { align: 'right' });
  doc.text(`Date: ${formatDateSafe(inv.invoice_date || inv.created_at, 'dd MMM yyyy')}`, 196, 41, { align: 'right' });
  if (inv.status) {
    doc.text(`Status: ${inv.status}`, 196, 46.5, { align: 'right' });
  }

  // Divider
  doc.setDrawColor(225, 235, 228);
  doc.setLineWidth(0.4);
  doc.line(14, 52, 196, 52);

  // Bill To & Ship To Blocks
  const billingLines = normalizeAddressLines(
    inv.billing_address || inv.shipping_address || {},
    inv.customer_name,
    inv.customer_phone
  );
  if (inv.customer_email) billingLines.push(inv.customer_email);

  const shippingLines = normalizeAddressLines(
    inv.shipping_address || inv.billing_address || {},
    inv.customer_name,
    inv.customer_phone
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(82, 100, 90);
  doc.text('BILL TO', 14, 59);
  doc.text('SHIP TO', 110, 59);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 32, 24);
  doc.text(billingLines.length ? billingLines : ['Customer'], 14, 65, { maxWidth: 86 });
  doc.text(shippingLines.length ? shippingLines : ['Same as billing address'], 110, 65, { maxWidth: 86 });

  const startTableY = Math.max(88, 65 + Math.max(billingLines.length, shippingLines.length) * 4.8 + 6);

  const products = Array.isArray(inv.product_details) ? inv.product_details : [];
  const tableRows = products.map((p, idx) => {
    const qty = Number(p.quantity || 1);
    const unitPrice = Number(p.unit_price ?? p.price ?? 0);
    const lineTotal = Number(p.final_price ?? p.total_price ?? p.total ?? unitPrice * qty);
    return [
      String(idx + 1),
      p.product_name || p.name || 'Item',
      p.hsn_code || hsn,
      p.weight_label || p.variant || p.sku || '—',
      String(qty),
      fmtAmt(unitPrice),
      p.discount ? fmtAmt(p.discount) : '—',
      fmtAmt(lineTotal),
    ];
  });

  autoTable(doc, {
    startY: startTableY,
    head: [['#', 'Description', 'HSN', 'Variant', 'Qty', 'Rate', 'Disc.', 'Amount']],
    body: tableRows.length > 0 ? tableRows : [['1', 'Order Items', hsn, '—', '1', fmtAmt(inv.subtotal || inv.grand_total), '—', fmtAmt(inv.grand_total)]],
    theme: 'striped',
    headStyles: { fillColor: [10, 90, 50], textColor: [255, 255, 255], fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.5, textColor: [17, 32, 24] },
    alternateRowStyles: { fillColor: [246, 248, 246] },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      2: { cellWidth: 20, halign: 'center' },
      4: { cellWidth: 12, halign: 'center' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  const lastY = (doc.getLastAutoTable?.()?.finalY ?? doc.lastAutoTable?.finalY ?? startTableY + 25) + 8;

  // Totals & Tax Breakdown
  const subtotal = Number(inv.subtotal ?? inv.grand_total ?? 0);
  const discount = Number(inv.discount ?? 0);
  const shippingAmt = Number(inv.shipping_charges ?? inv.shipping ?? 0);
  const cgst = Number(inv.cgst_amount ?? 0);
  const sgst = Number(inv.sgst_amount ?? 0);
  const igst = Number(inv.igst_amount ?? 0);
  const totalTax = Number(inv.tax ?? (cgst + sgst + igst));
  const grandTotal = Number(inv.grand_total ?? Math.max(0, subtotal - discount + shippingAmt));

  const summaryLines = [
    ['Subtotal', fmtAmt(subtotal)],
  ];
  if (discount > 0) {
    summaryLines.push(['Discount', `-${fmtAmt(discount)}`]);
  }
  summaryLines.push(['Shipping', shippingAmt > 0 ? fmtAmt(shippingAmt) : 'FREE']);

  if (isTaxInvoice) {
    const mode = (inv.tax_mode || '').toLowerCase();
    const shipState = (inv.shipping_address?.state || '').trim().toLowerCase();
    const origState = String(businessState).trim().toLowerCase();
    const isInterState = mode === 'igst' || igst > 0 || (shipState && origState && shipState !== origState);

    if (isInterState) {
      const igstVal = igst > 0 ? igst : totalTax;
      summaryLines.push(['IGST', fmtAmt(igstVal)]);
    } else if (cgst > 0 || sgst > 0) {
      summaryLines.push(['CGST', fmtAmt(cgst)]);
      summaryLines.push(['SGST', fmtAmt(sgst)]);
    } else if (totalTax > 0) {
      const half = Number((totalTax / 2).toFixed(2));
      summaryLines.push(['CGST', fmtAmt(half)]);
      summaryLines.push(['SGST', fmtAmt(Number((totalTax - half).toFixed(2)))]);
    }
  } else if (totalTax > 0) {
    summaryLines.push(['Tax', fmtAmt(totalTax)]);
  }

  let yPos = lastY;
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(82, 100, 90);
  for (const [label, val] of summaryLines) {
    doc.text(`${label}:`, 132, yPos);
    doc.setTextColor(17, 32, 24);
    doc.text(val, 196, yPos, { align: 'right' });
    doc.setTextColor(82, 100, 90);
    yPos += 5.5;
  }

  doc.setDrawColor(200, 216, 205);
  doc.line(132, yPos, 196, yPos);
  yPos += 6.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(10, 90, 50);
  doc.text('Grand Total:', 132, yPos);
  doc.text(fmtAmt(grandTotal), 196, yPos, { align: 'right' });

  // Declaration & Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 100, 90);
  const noteText = isTaxInvoice
    ? 'Tax Invoice issued under GST rules. Certified that particulars given above are true and correct.'
    : 'Bill of Supply issued without GST charge. Certified that particulars given above are true and correct.';
  doc.text(noteText, 14, 272);
  doc.text(
    `${storeName} | ${storeSettings?.support_email || 'support@swadyum.store'} | ${storeSettings?.support_phone || ''}`,
    14,
    278
  );
}

/**
 * Generates and downloads a GST Tax Invoice or Bill of Supply PDF.
 * @param {object} inv Invoice row from `invoices` table
 * @param {object} [storeSettings] Store configuration from `store_settings`
 * @param {object} [options] { download: true, openInNewTab: false }
 */
export function generateGstInvoicePdf(inv, storeSettings = {}, options = {}) {
  const { download = true, openInNewTab = false } = options;
  const doc = new jsPDF();
  drawInvoicePage(doc, inv, storeSettings);

  if (openInNewTab && typeof window !== 'undefined') {
    const blobUrl = doc.output('bloburl');
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
  }
  if (download) {
    doc.save(`${inv.invoice_number || `INV-${shortId(inv.order_id)}`}.pdf`);
  }
  return doc;
}

/**
 * Generates a combined Dispatch Packing Slip + GST Invoice PDF for 1-click fulfillment.
 * Also opens the courier label URL if available.
 */
export function printDispatchPackPdf(order, shipment = null, invoice = null, storeSettings = {}) {
  const doc = new jsPDF();
  const storeName = (storeSettings?.store_name || 'SWADYUM').toUpperCase();
  const shipping = order?.shipping_address || order?.shipping_details || {};
  const shipLines = normalizeAddressLines(shipping, order?.customer_name, order?.customer_phone);
  const awb = shipment?.awb_code || order?.tracking_number || 'PENDING AWB';
  const courier = shipment?.courier_name || order?.courier_name || 'Velocity';
  const method = (order?.payment_method || '').toLowerCase();
  const isCod = method === 'cod' || method === 'cash on delivery';

  // Header
  doc.setFillColor(17, 32, 24);
  doc.rect(0, 0, 210, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${storeName} — DISPATCH PACKING SLIP`, 14, 11.5);
  doc.setFontSize(10);
  doc.text(`ORDER #${shortId(order?.id)}`, 196, 11.5, { align: 'right' });

  // Shipping & AWB Summary Box
  doc.setTextColor(17, 32, 24);
  doc.setDrawColor(200, 216, 205);
  doc.roundedRect(14, 24, 182, 46, 2, 2);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(82, 100, 90);
  doc.text('DELIVER TO:', 19, 31);
  doc.text('SHIPMENT DETAILS:', 120, 31);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(17, 32, 24);
  doc.text(shipLines.length ? shipLines : ['Customer'], 19, 37, { maxWidth: 94 });

  doc.setFont('helvetica', 'bold');
  doc.text(`AWB: ${awb}`, 120, 37);
  doc.setFont('helvetica', 'normal');
  doc.text(`Courier: ${courier}`, 120, 43);
  doc.text(`Payment: ${isCod ? `COD (${fmtAmt(order?.total)})` : 'PREPAID'}`, 120, 49);
  doc.text(`Order Date: ${formatDateSafe(order?.created_at, 'dd MMM yyyy')}`, 120, 55);
  if (storeSettings?.fssai_number) {
    doc.text(`FSSAI: ${storeSettings.fssai_number}`, 120, 61);
  }

  // Items Checklist Table
  const items = Array.isArray(order?.order_items) && order.order_items.length > 0
    ? order.order_items
    : Array.isArray(order?.items)
    ? order.items
    : [];

  const packRows = items.map((item, idx) => [
    '[  ]',
    String(idx + 1),
    item.product_name || item.name || 'Item',
    item.weight_label || item.weight || item.variant || '—',
    String(item.quantity || 1),
    fmtAmt(item.total_price ?? item.total ?? Number(item.unit_price ?? item.price ?? 0) * Number(item.quantity || 1)),
  ]);

  autoTable(doc, {
    startY: 78,
    head: [['Pack', '#', 'Product Name', 'Pack Size', 'Qty', 'Value']],
    body: packRows,
    theme: 'grid',
    headStyles: { fillColor: [10, 90, 50], textColor: [255, 255, 255], fontSize: 9 },
    bodyStyles: { fontSize: 9.5, textColor: [17, 32, 24] },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 10, halign: 'center' },
      4: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
      5: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  // Page 2: Tax Invoice / Bill of Supply
  doc.addPage();
  const invObj = invoice || buildInvoiceFromOrder(order, storeSettings);
  drawInvoicePage(doc, invObj, storeSettings);

  doc.save(`dispatch-${shortId(order?.id)}-${awb !== 'PENDING AWB' ? awb : 'pack'}.pdf`);

  if (shipment?.label_url && typeof window !== 'undefined') {
    window.open(shipment.label_url, '_blank', 'noopener,noreferrer');
  }
  return doc;
}
