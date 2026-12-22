'use client';

import { Printer } from 'lucide-react';

export function ReportPrintButton() {
  return (
    <button
      type="button"
      className="btn btn-primary"
      onClick={() => window.print()}
    >
      <Printer size={15} aria-hidden="true" /> Print / PDF
    </button>
  );
}
