import PDFDocument from 'pdfkit';

export interface InvoicePdfInput {
  store: {
    name: string;
    address: string | null;
    phone: string;
    gstin: string | null;
  };
  bill: {
    id: string;
    billNumber: string;
    orderId: string;
    orderNumber?: string;
    subtotalPaise: number;
    taxPaise: number;
    discountPaise: number;
    totalPaise: number;
    paymentStatus: string;
    paymentMethod: string | null;
    issuedAt: Date | string;
  };
  customer: {
    name: string;
    phone?: string | null;
  } | null;
  items: Array<{
    productName: string;
    unit: string;
    quantity: number;
    unitPricePaise: number;
    taxPaise: number;
    lineTotalPaise: number;
  }>;
}

function formatRs(paise: number): string {
  return `Rs. ${(paise / 100).toFixed(2)}`;
}

const LEFT = 44;
const RIGHT = 551; // A4 width 595.28 - 44
const CONTENT_W = RIGHT - LEFT;

const COL_PRODUCT_X = LEFT;
const COL_PRODUCT_W = 215;
const COL_QTY_X = 265;
const COL_QTY_W = 62;
const COL_RATE_X = 332;
const COL_RATE_W = 70;
const COL_GST_X = 406;
const COL_GST_W = 62;
const COL_TOTAL_X = 472;
const COL_TOTAL_W = 79;

export async function generateInvoicePdfBuffer(input: InvoicePdfInput): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, autoFirstPage: true });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let y = 44;

    const drawDivider = (atY: number, color = '#d1d5db') => {
      doc.save().strokeColor(color).lineWidth(0.8).moveTo(LEFT, atY).lineTo(RIGHT, atY).stroke().restore();
    };

    const drawTableHeader = (atY: number): number => {
      doc.save();
      doc.rect(LEFT, atY, CONTENT_W, 22).fill('#f3f4f6');
      doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9);
      const textY = atY + 6;
      doc.text('Product', COL_PRODUCT_X + 4, textY, { width: COL_PRODUCT_W - 4 });
      doc.text('Qty', COL_QTY_X, textY, { width: COL_QTY_W, align: 'right' });
      doc.text('Unit Price', COL_RATE_X, textY, { width: COL_RATE_W, align: 'right' });
      doc.text('GST', COL_GST_X, textY, { width: COL_GST_W, align: 'right' });
      doc.text('Amount', COL_TOTAL_X, textY, { width: COL_TOTAL_W - 4, align: 'right' });
      doc.restore();
      return atY + 26;
    };

    // 1. Store Header (left) & Invoice Meta (right)
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(17);
    doc.text(input.store.name, LEFT, y, { width: 310 });
    const storeNameH = doc.heightOfString(input.store.name, { width: 310 });

    let leftY = y + storeNameH + 3;
    doc.font('Helvetica').fontSize(9).fillColor('#4b5563');
    if (input.store.address) {
      doc.text(input.store.address, LEFT, leftY, { width: 310 });
      leftY += doc.heightOfString(input.store.address, { width: 310 }) + 2;
    }
    const contactLine = `Phone: ${input.store.phone}${input.store.gstin ? `  |  GSTIN: ${input.store.gstin}` : ''}`;
    doc.text(contactLine, LEFT, leftY, { width: 310 });
    leftY += doc.heightOfString(contactLine, { width: 310 });

    let rightY = y;
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(12);
    doc.text('RETAIL TAX INVOICE', 360, rightY, { width: RIGHT - 360, align: 'right' });
    rightY += 18;
    doc.font('Helvetica').fontSize(9).fillColor('#374151');
    doc.text(`Invoice No: ${input.bill.billNumber}`, 360, rightY, { width: RIGHT - 360, align: 'right' });
    rightY += 13;
    doc.text(
      `Order No: ${input.bill.orderNumber ?? input.bill.orderId.slice(0, 8)}`,
      360,
      rightY,
      { width: RIGHT - 360, align: 'right' },
    );
    rightY += 13;
    const invoiceDate = new Date(input.bill.issuedAt).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    doc.text(`Date: ${invoiceDate}`, 360, rightY, { width: RIGHT - 360, align: 'right' });
    rightY += 13;

    y = Math.max(leftY, rightY) + 12;
    drawDivider(y);
    y += 10;

    // 2. Customer & Payment Meta Row
    doc.font('Helvetica').fontSize(9.5).fillColor('#111827');
    const customerLabel = `Customer: ${input.customer?.name ?? 'Walk-in Customer'}${input.customer?.phone ? ` (${input.customer.phone})` : ''}`;
    doc.text(customerLabel, LEFT, y, { width: 320 });
    const paymentLabel = `Payment: ${input.bill.paymentStatus.toUpperCase()}${input.bill.paymentMethod ? ` (${input.bill.paymentMethod.toUpperCase()})` : ''}`;
    doc.text(paymentLabel, 360, y, { width: RIGHT - 360, align: 'right' });
    y += 20;

    // 3. Itemized Product Table
    y = drawTableHeader(y);

    doc.font('Helvetica').fontSize(9).fillColor('#111827');
    for (const item of input.items) {
      const nameHeight = doc.heightOfString(item.productName, { width: COL_PRODUCT_W - 6 });
      const rowHeight = Math.max(16, nameHeight) + 8;

      if (y + rowHeight > 730) {
        doc.addPage();
        y = 44;
        y = drawTableHeader(y);
        doc.font('Helvetica').fontSize(9).fillColor('#111827');
      }

      doc.text(item.productName, COL_PRODUCT_X + 4, y + 3, { width: COL_PRODUCT_W - 6 });
      doc.text(`${item.quantity} ${item.unit}`, COL_QTY_X, y + 3, {
        width: COL_QTY_W,
        align: 'right',
      });
      doc.text(formatRs(item.unitPricePaise), COL_RATE_X, y + 3, {
        width: COL_RATE_W,
        align: 'right',
      });
      doc.text(formatRs(item.taxPaise), COL_GST_X, y + 3, {
        width: COL_GST_W,
        align: 'right',
      });
      doc.text(formatRs(item.lineTotalPaise), COL_TOTAL_X, y + 3, {
        width: COL_TOTAL_W - 4,
        align: 'right',
      });

      y += rowHeight;
      drawDivider(y, '#e5e7eb');
      y += 2;
    }

    // 4. Totals Summary (page-break safe)
    if (y + 115 > 760) {
      doc.addPage();
      y = 44;
    }

    y += 10;
    const labelX = 350;
    const labelW = 115;
    const valX = 470;
    const valW = RIGHT - valX;

    const drawSummaryRow = (label: string, value: string, bold = false, fontSize = 9.5) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize).fillColor('#111827');
      doc.text(label, labelX, y, { width: labelW, align: 'left' });
      doc.text(value, valX, y, { width: valW, align: 'right' });
      y += fontSize + 6;
    };

    drawSummaryRow('Subtotal', formatRs(input.bill.subtotalPaise));
    if (input.bill.discountPaise > 0) {
      drawSummaryRow('Discount', `-${formatRs(input.bill.discountPaise)}`);
    }
    drawSummaryRow('GST Breakdown', formatRs(input.bill.taxPaise));
    drawDivider(y - 2, '#9ca3af');
    y += 4;
    drawSummaryRow('Grand Total', formatRs(input.bill.totalPaise), true, 12);

    // 5. Footer Thank-You
    y += 14;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#6b7280')
      .text(`Thank you for shopping with ${input.store.name}!`, LEFT, y, {
        width: CONTENT_W,
        align: 'center',
      });

    doc.end();
  });
}
