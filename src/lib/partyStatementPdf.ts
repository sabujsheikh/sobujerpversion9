import { jsPDF } from 'jspdf';
import type { PartyPaymentAllocation, PartyStatementResponse, ReceivePaySummaryResponse } from '../types';

function fmtAmount(value: number | null | undefined): string {
  const num = Number(value || 0);
  return `BDT ${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function drawCompanyHeader(doc: jsPDF, pageW: number, margin: number, docTitle: string, subTitle: string): number {
  let y = margin;

  doc.setFont('times', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(22, 50, 79);
  doc.text('MIRAGE', margin, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('P E R F U M E S', margin + 0.5, y + 10.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(22, 50, 79);
  doc.text(docTitle, pageW - margin, y + 5.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 110, 125);
  doc.text(subTitle, pageW - margin, y + 10.5, { align: 'right' });

  y += 16;
  doc.setDrawColor(215, 220, 228);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);
  return y + 7;
}

export function generatePartyStatementPdf(statement: PartyStatementResponse): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 15;
  const contentW = pageW - margin * 2;

  const isCustomer = statement.party_type === 'customer';
  const title = isCustomer ? 'CUSTOMER LEDGER STATEMENT' : 'SUPPLIER LEDGER STATEMENT';
  const rangeLabel =
    statement.from_date || statement.to_date
      ? `Period: ${statement.from_date || 'Start'} to ${statement.to_date || 'Today'}`
      : 'Period: All Transactions';

  let y = drawCompanyHeader(doc, pageW, margin, title, rangeLabel);

  // Party & Business Metadata Row
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(statement.party.name, margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(90, 100, 115);
  if (statement.party.phone) {
    doc.text(`Phone: ${statement.party.phone}`, margin, y + 4.5);
  }
  if (statement.party.address) {
    const addrLines = doc.splitTextToSize(statement.party.address, 95);
    doc.text(addrLines.slice(0, 2), margin, y + 9);
  }

  doc.text('Mirage Perfumes · Dhaka, Bangladesh', pageW - margin, y, { align: 'right' });
  doc.text(`Generated: ${new Date().toISOString().slice(0, 10)}`, pageW - margin, y + 4.5, { align: 'right' });
  if (statement.from_date) {
    doc.text(`Opening Balance (${statement.from_date}): ${fmtAmount(statement.opening_balance_in_range)}`, pageW - margin, y + 9, {
      align: 'right',
    });
  }

  y += 18;

  // 4 Summary KPI Boxes
  const kpis = [
    { label: isCustomer ? 'Total Sales' : 'Total Purchases', value: fmtAmount(statement.summary.total_billed), color: [22, 50, 79] as const },
    { label: 'Paid / Returned', value: fmtAmount(statement.summary.paid_or_returned), color: [22, 163, 74] as const },
    { label: isCustomer ? 'Outstanding Due' : 'Outstanding Payable', value: fmtAmount(statement.summary.outstanding_due), color: [220, 38, 38] as const },
    { label: 'Advance Balance', value: fmtAmount(statement.summary.advance_balance), color: [8, 145, 178] as const },
  ];

  const boxGap = 3;
  const boxW = (contentW - boxGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const bx = margin + idx * (boxW + boxGap);
    doc.setFillColor(246, 248, 250);
    doc.setDrawColor(225, 229, 235);
    doc.roundedRect(bx, y, boxW, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 110, 125);
    doc.text(k.label, bx + 2.5, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.text(k.value, bx + 2.5, y + 11.2);
  });

  y += 21;

  // Unpaid Invoices Section (if any)
  if (statement.unpaid_invoices.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text('Outstanding Invoices', margin, y);
    y += 4;

    doc.setFillColor(240, 243, 247);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(75, 85, 99);
    doc.text('Date', margin + 2, y + 4.4);
    doc.text('Reference', margin + 32, y + 4.4);
    doc.text('Total', margin + 125, y + 4.4, { align: 'right' });
    doc.text('Due', margin + contentW - 2, y + 4.4, { align: 'right' });
    y += 6.5;

    doc.setFont('helvetica', 'normal');
    for (const inv of statement.unpaid_invoices) {
      if (y > pageH - 28) {
        doc.addPage();
        y = margin;
      }
      doc.setTextColor(30, 41, 59);
      doc.text(inv.invoice_date || '-', margin + 2, y + 4.5);
      doc.text(inv.invoice_number, margin + 32, y + 4.5);
      doc.text(fmtAmount(inv.total), margin + 125, y + 4.5, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(220, 38, 38);
      doc.text(fmtAmount(inv.due), margin + contentW - 2, y + 4.5, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setDrawColor(235, 238, 242);
      doc.line(margin, y + 6, pageW - margin, y + 6);
      y += 6;
    }
    y += 6;
  }

  // All Transactions Table
  if (y > pageH - 35) {
    doc.addPage();
    y = margin;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Transactions (${statement.transactions.length})`, margin, y);
  y += 4;

  const drawTxHeader = () => {
    doc.setFillColor(22, 50, 79);
    doc.rect(margin, y, contentW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('Date', margin + 2, y + 4.7);
    doc.text('Type', margin + 22, y + 4.7);
    doc.text('Reference', margin + 48, y + 4.7);
    doc.text('Details', margin + 76, y + 4.7);
    doc.text('Bill', margin + 132, y + 4.7, { align: 'right' });
    doc.text('Paid', margin + 156, y + 4.7, { align: 'right' });
    doc.text('Balance', margin + contentW - 2, y + 4.7, { align: 'right' });
    y += 7;
  };

  drawTxHeader();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);

  for (const row of statement.transactions) {
    const detailLines = doc.splitTextToSize(row.details || '-', 42);
    const rowH = Math.max(6.2, detailLines.length * 3.5 + 2.5);
    if (y + rowH > pageH - 18) {
      doc.addPage();
      y = margin;
      drawTxHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
    }

    const isRev = row.status === 'reversed';
    doc.setTextColor(isRev ? 150 : 30, isRev ? 155 : 41, isRev ? 165 : 59);
    doc.text(row.date || '-', margin + 2, y + 4.2);
    doc.text(isRev ? `${row.type_label} (Rev)` : row.type_label, margin + 22, y + 4.2);
    doc.text((row.reference || '-').slice(0, 18), margin + 48, y + 4.2);
    doc.text(detailLines.slice(0, 2), margin + 76, y + 4.2);
    doc.text(row.bill !== null ? fmtAmount(row.bill) : '-', margin + 132, y + 4.2, { align: 'right' });
    doc.text(row.paid !== null ? fmtAmount(row.paid) : '-', margin + 156, y + 4.2, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(fmtAmount(row.balance), margin + contentW - 2, y + 4.2, { align: 'right' });
    doc.setFont('helvetica', 'normal');

    doc.setDrawColor(235, 238, 242);
    doc.line(margin, y + rowH, pageW - margin, y + rowH);
    y += rowH;
  }

  const safeName = statement.party.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32);
  doc.save(`Statement-${safeName}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generatePaymentVoucherPdf(params: {
  voucher_number: string;
  party_type: 'customer' | 'supplier';
  party_name: string;
  party_phone?: string;
  payment_date: string;
  type_label: string;
  amount: number;
  payment_method?: string;
  payment_account_name?: string;
  transaction_ref?: string;
  note?: string;
  allocations?: PartyPaymentAllocation[];
  status?: 'completed' | 'reversed';
  reversal_reason?: string;
  created_by_name?: string;
}): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 18;
  const contentW = pageW - margin * 2;

  const title =
    params.party_type === 'customer' ? 'PAYMENT RECEIPT VOUCHER' : 'SUPPLIER PAYMENT VOUCHER';
  let y = drawCompanyHeader(doc, pageW, margin, title, `Voucher: ${params.voucher_number}`);

  if (params.status === 'reversed') {
    doc.setFillColor(254, 240, 240);
    doc.setDrawColor(220, 38, 38);
    doc.roundedRect(margin, y, contentW, 10, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(220, 38, 38);
    doc.text(
      `REVERSED VOUCHER${params.reversal_reason ? ` — Reason: ${params.reversal_reason}` : ''}`,
      margin + 4,
      y + 6.3
    );
    y += 14;
  }

  doc.setFillColor(247, 249, 251);
  doc.setDrawColor(225, 229, 235);
  doc.roundedRect(margin, y, contentW, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 110, 125);
  doc.text(params.party_type === 'customer' ? 'Customer' : 'Supplier', margin + 5, y + 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(22, 50, 79);
  doc.text(params.party_name, margin + 5, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(90, 100, 115);
  if (params.party_phone) doc.text(`Phone: ${params.party_phone}`, margin + 5, y + 18.5);
  doc.text(`Type: ${params.type_label}`, margin + 5, y + 24);
  doc.text(`Date: ${params.payment_date}`, margin + 5, y + 29.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 110, 125);
  doc.text('Amount', pageW - margin - 5, y + 7, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(22, 163, 74);
  doc.text(fmtAmount(params.amount), pageW - margin - 5, y + 14.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(90, 100, 115);
  doc.text(`Method: ${params.payment_method || 'Cash'}`, pageW - margin - 5, y + 21, { align: 'right' });
  if (params.payment_account_name) {
    doc.text(`Account: ${params.payment_account_name}`, pageW - margin - 5, y + 26, { align: 'right' });
  }
  if (params.transaction_ref) {
    doc.text(`Ref: ${params.transaction_ref}`, pageW - margin - 5, y + 31, { align: 'right' });
  }

  y += 42;

  if (params.note) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Note:', margin, y);
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(params.note, contentW);
    doc.text(noteLines, margin, y + 5);
    y += 7 + noteLines.length * 4;
  }

  if (params.allocations && params.allocations.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text('Invoice Allocation Breakdown', margin, y);
    y += 4;

    doc.setFillColor(22, 50, 79);
    doc.rect(margin, y, contentW, 7, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Invoice Ref', margin + 3, y + 4.7);
    doc.text('Date', margin + 48, y + 4.7);
    doc.text('Invoice Total', margin + 98, y + 4.7, { align: 'right' });
    doc.text('Allocated', margin + 136, y + 4.7, { align: 'right' });
    doc.text('Remaining Due', margin + contentW - 3, y + 4.7, { align: 'right' });
    y += 7;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    for (const a of params.allocations) {
      doc.text(a.invoice_number, margin + 3, y + 4.8);
      doc.text(a.invoice_date || '-', margin + 48, y + 4.8);
      doc.text(fmtAmount(a.invoice_total), margin + 98, y + 4.8, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(fmtAmount(a.amount_allocated), margin + 136, y + 4.8, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(fmtAmount(a.remaining_due_after), margin + contentW - 3, y + 4.8, { align: 'right' });
      doc.setDrawColor(230, 234, 240);
      doc.line(margin, y + 6.5, pageW - margin, y + 6.5);
      y += 6.5;
    }
    y += 8;
  }

  y = Math.max(y + 12, 220);
  doc.setDrawColor(200, 206, 214);
  doc.line(margin, y, margin + 55, y);
  doc.line(pageW - margin - 55, y, pageW - margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 110, 125);
  doc.text(`Prepared by: ${params.created_by_name || 'Accounts'}`, margin, y + 4.5);
  doc.text('Authorized Signature', pageW - margin, y + 4.5, { align: 'right' });

  doc.save(`Voucher-${params.voucher_number}.pdf`);
}

export function generateReceivePaySummaryPdf(
  summary: ReceivePaySummaryResponse,
  options?: { onlyWithDueOrAdvance?: boolean; search?: string }
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;

  const rangeLabel =
    summary.from_date || summary.to_date
      ? `Period: ${summary.from_date || 'Start'} to ${summary.to_date || 'Today'}`
      : 'Period: All Dates';

  let y = drawCompanyHeader(doc, pageW, margin, 'RECEIVE / PAY SUMMARY', rangeLabel);

  const netRecPay =
    summary.totals.net_receivable_payable ??
    summary.totals.total_customer_receivable - summary.totals.total_supplier_payable;

  const kpis = [
    { label: 'Customers owe you', value: fmtAmount(summary.totals.total_customer_receivable), color: [220, 38, 38] as const },
    { label: 'You owe suppliers', value: fmtAmount(summary.totals.total_supplier_payable), color: [220, 38, 38] as const },
    { label: 'Customer advance', value: fmtAmount(summary.totals.total_customer_advance), color: [22, 163, 74] as const },
    {
      label: 'Net (receivable - payable)',
      value: fmtAmount(netRecPay),
      color: netRecPay < 0 ? ([220, 38, 38] as const) : ([22, 163, 74] as const),
    },
  ];

  const boxGap = 3;
  const boxW = (contentW - boxGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const bx = margin + idx * (boxW + boxGap);
    doc.setFillColor(246, 248, 250);
    doc.setDrawColor(225, 229, 235);
    doc.roundedRect(bx, y, boxW, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 110, 125);
    doc.text(k.label, bx + 2.5, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.text(k.value, bx + 2.5, y + 11.2);
  });
  y += 21;

  const q = (options?.search || '').trim().toLowerCase();
  const onlyActive = options?.onlyWithDueOrAdvance ?? false;
  const filterParty = (r: { name: string; phone: string; outstanding_due: number; advance_balance: number }) => {
    if (onlyActive && r.outstanding_due <= 0.005 && r.advance_balance <= 0.005) return false;
    if (q && !r.name.toLowerCase().includes(q) && !(r.phone || '').toLowerCase().includes(q)) return false;
    return true;
  };

  const custRows = summary.customers.filter(filterParty);
  const suppRows = summary.suppliers.filter(filterParty);

  const renderSection = (
    title: string,
    billedLabel: string,
    rows: typeof custRows,
    includeAdvanceCol: boolean
  ) => {
    if (y > pageH - 35) {
      doc.addPage();
      y = margin;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(`${title} (${rows.length})`, margin, y);
    y += 4;

    doc.setFillColor(22, 50, 79);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    doc.text('Name', margin + 2, y + 4.5);
    doc.text('Phone', margin + 45, y + 4.5);
    doc.text(billedLabel, margin + 88, y + 4.5, { align: 'right' });
    doc.text('Paid / ret.', margin + 112, y + 4.5, { align: 'right' });
    doc.text('Due', margin + 134, y + 4.5, { align: 'right' });
    if (includeAdvanceCol) {
      doc.text('Advance', margin + 156, y + 4.5, { align: 'right' });
      doc.text('0-30d', margin + contentW - 2, y + 4.5, { align: 'right' });
    } else {
      doc.text('0-30d', margin + 158, y + 4.5, { align: 'right' });
      doc.text('31+d', margin + contentW - 2, y + 4.5, { align: 'right' });
    }
    y += 6.8;

    doc.setFont('helvetica', 'normal');
    for (const r of rows) {
      if (y > pageH - 18) {
        doc.addPage();
        y = margin;
      }
      doc.setTextColor(30, 41, 59);
      doc.text(r.name.slice(0, 26), margin + 2, y + 4.3);
      doc.text((r.phone || '-').slice(0, 15), margin + 45, y + 4.3);
      doc.text(fmtAmount(r.total_billed), margin + 88, y + 4.3, { align: 'right' });
      doc.text(fmtAmount(r.paid_or_returned), margin + 112, y + 4.3, { align: 'right' });
      doc.setTextColor(r.outstanding_due > 0.005 ? 220 : 30, r.outstanding_due > 0.005 ? 38 : 41, r.outstanding_due > 0.005 ? 38 : 59);
      doc.text(fmtAmount(r.outstanding_due), margin + 134, y + 4.3, { align: 'right' });
      doc.setTextColor(30, 41, 59);
      if (includeAdvanceCol) {
        doc.text(fmtAmount(r.advance_balance), margin + 156, y + 4.3, { align: 'right' });
        doc.text(fmtAmount(r.age_0_30 || 0), margin + contentW - 2, y + 4.3, { align: 'right' });
      } else {
        doc.text(fmtAmount(r.age_0_30 || 0), margin + 158, y + 4.3, { align: 'right' });
        doc.text(fmtAmount((r.age_31_60 || 0) + (r.age_60_plus || 0)), margin + contentW - 2, y + 4.3, { align: 'right' });
      }
      doc.setDrawColor(235, 238, 242);
      doc.line(margin, y + 6, pageW - margin, y + 6);
      y += 6;
    }
    y += 7;
  };

  renderSection('Customers', 'Sales', custRows, true);
  renderSection('Suppliers', 'Purchases', suppRows, false);

  doc.save(`Receive-Pay-Summary-${new Date().toISOString().slice(0, 10)}.pdf`);
}
