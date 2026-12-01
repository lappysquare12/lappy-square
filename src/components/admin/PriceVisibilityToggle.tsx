'use client';

import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { formatMaskedPrice } from '@/lib/price';

interface PriceVisibilityToggleProps {
  showFullPrice: boolean;
  price?: string | number;
  onChange: (next: boolean) => void;
  compact?: boolean;
}

export default function PriceVisibilityToggle({
  showFullPrice,
  price,
  onChange,
  compact = false,
}: PriceVisibilityToggleProps) {
  const numPrice = Number(price || 0);
  const preview =
    numPrice > 0
      ? showFullPrice
        ? `Live Preview: ₹${Math.round(numPrice).toLocaleString('en-IN')}`
        : `Live Preview: ${formatMaskedPrice(numPrice)}`
      : showFullPrice
      ? 'Full exact price will be visible'
      : 'Default masked mode (e.g. ₹2X,XXX)';

  return (
    <div
      className={`rounded-2xl border transition-colors ${
        compact ? 'p-3' : 'p-3.5 sm:p-4'
      } ${
        showFullPrice
          ? 'bg-emerald-50/70 border-emerald-200'
          : 'bg-slate-50 border-slate-200/80'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              showFullPrice
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            {showFullPrice ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900">
              Storefront Price Display:{' '}
              <span className={showFullPrice ? 'text-emerald-700' : 'text-slate-600'}>
                {showFullPrice ? 'Full Price ON' : 'Masked Price (Default OFF)'}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">{preview}</p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={showFullPrice}
          onClick={() => onChange(!showFullPrice)}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer border ${
            showFullPrice
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs'
              : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              showFullPrice ? 'bg-white' : 'bg-slate-400'
            }`}
          />
          <span>{showFullPrice ? 'Full Price Active' : 'Masked Active'}</span>
        </button>
      </div>
    </div>
  );
}
