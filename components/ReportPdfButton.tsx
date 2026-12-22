'use client';

import { useState } from 'react';
import { FileDown } from 'lucide-react';

interface ReportPdfProps {
  spaceName: string;
  currency: string;
  rangeLabel: string;
  totalFormatted: string;
  expenseCount: number;
  categories: Array<{ name: string; amountFormatted: string; pct: number }>;
  months: Array<{ month: string; amountFormatted: string }>;
}

export function ReportPdfButton({
  spaceName,
  currency,
  rangeLabel,
  totalFormatted,
  expenseCount,
  categories,
  months,
}: ReportPdfProps) {
  const [busy, setBusy] = useState(false);

  const handleDownloadPdf = async () => {
    setBusy(true);
    try {
      // Lazy-load jsPDF only when user clicks Download PDF
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });

      // Clean ivory/white print-friendly report layout
      let y = 52;
      doc.setFontSize(20);
      doc.setTextColor(20, 20, 24);
      doc.text(`${spaceName} — Financial Report`, 44, y);
      y += 20;

      doc.setFontSize(10.5);
      doc.setTextColor(95, 95, 105);
      doc.text(`Period: ${rangeLabel}  |  Currency: ${currency}  |  Generated: ${new Date().toISOString().slice(0, 10)}`, 44, y);
      y += 28;

      doc.setDrawColor(210, 210, 215);
      doc.line(44, y, 550, y);
      y += 24;

      doc.setFontSize(13);
      doc.setTextColor(20, 20, 24);
      doc.text(`Total Spending: ${totalFormatted} (${expenseCount} expenses)`, 44, y);
      y += 28;

      if (months.length > 0) {
        doc.setFontSize(12);
        doc.text('Monthly Spending Trend', 44, y);
        y += 18;
        doc.setFontSize(10);
        for (const m of months) {
          doc.text(m.month, 52, y);
          doc.text(m.amountFormatted, 540, y, { align: 'right' });
          y += 16;
          if (y > 760) { doc.addPage(); y = 52; }
        }
        y += 12;
      }

      if (categories.length > 0) {
        doc.setFontSize(12);
        doc.text('Category Breakdown', 44, y);
        y += 18;
        doc.setFontSize(10);
        for (const c of categories) {
          doc.text(`${c.name} (${c.pct}%)`, 52, y);
          doc.text(c.amountFormatted, 540, y, { align: 'right' });
          y += 16;
          if (y > 760) { doc.addPage(); y = 52; }
        }
      }

      const safeName = spaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'spaces';
      doc.save(`${safeName}-report-${rangeLabel.toLowerCase().replace(/\s+/g, '-')}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn btn-primary" disabled={busy} onClick={handleDownloadPdf}>
      <FileDown size={15} aria-hidden="true" /> {busy ? 'Building PDF…' : 'Download PDF'}
    </button>
  );
}
