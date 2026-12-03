'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { useProductVariant } from './ProductVariantContext';

interface Props {
  sellingPrice: number;
  discountPrice: number | null;
  stockStatus: string;
  model?: string | null;
  sku?: string | null;
}

function fmt(n: number): string {
  return `৳${Math.round(n).toLocaleString()}`;
}

function adjustmentLabel(adj: number): string | null {
  if (!adj) return null;
  return adj > 0 ? `+${fmt(adj)}` : `−${fmt(Math.abs(adj))}`;
}

export default function ProductPriceWithOptions({ sellingPrice, discountPrice, stockStatus, model, sku }: Props) {
  const variant = useProductVariant();

  const regularPrice = Number(sellingPrice || 0);
  const rawDiscount = discountPrice !== null && discountPrice !== undefined ? Number(discountPrice) : 0;
  const hasDiscount = !isNaN(rawDiscount) && rawDiscount > 0 && regularPrice > 0 && rawDiscount < regularPrice;
  const basePrice = hasDiscount ? rawDiscount : regularPrice;

  const adjustment = variant?.totalAdjustment ?? 0;
  const currentPrice = Math.max(0, basePrice + adjustment);
  const isCallForPrice = stockStatus === 'Call for Price';
  const isOutOfStock = stockStatus === 'Out of Stock';

  return (
    <div className="flex flex-col gap-4">
      {/* Price row (same look as before, now option-aware) */}
      <div className="flex items-center gap-3 flex-wrap">
        {isCallForPrice ? (
          <span className="text-2xl font-bold text-[#2340D0] dark:text-[#4F6BEA]">Call for Price</span>
        ) : isOutOfStock ? (
          <span className="text-2xl font-bold text-rose-500">Out of Stock</span>
        ) : (
          <>
            <span className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight font-mono">
              {fmt(currentPrice)}
            </span>
            <span className="text-sm text-slate-500 dark:text-slate-400">(Cash Price)</span>
            {hasDiscount && (
              <span className="text-base text-slate-400 dark:text-slate-500 line-through font-mono">
                {fmt(regularPrice + adjustment)}
              </span>
            )}
            {adjustment !== 0 && (
              <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${adjustment > 0 ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'}`}>
                {adjustment > 0 ? `+${fmt(adjustment)}` : `−${fmt(Math.abs(adjustment))}`} for selected options
              </span>
            )}
          </>
        )}
        {(model || sku) && (
          <span className="ml-auto px-3 py-1 rounded-lg border border-[#B8400A] text-[#B8400A] dark:text-[#FF8A47] dark:border-[#FF8A47]/50 text-xs font-semibold">
            {model || sku}
          </span>
        )}
      </div>

      {/* Option selectors — shown directly under the price */}
      {variant && variant.options.length > 0 && (
        <div className="flex flex-col gap-4">
          {variant.options.map((group) => {
            const selectedId = variant.selected[group.id];
            return (
              <div key={group.id}>
                <div className="flex items-baseline gap-2 mb-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">{group.name}</span>
                  {selectedId != null && (
                    <span className="text-sm text-slate-500 dark:text-slate-400">
                      : {group.values.find((v) => v.id === selectedId)?.label}
                    </span>
                  )}
                  {!group.is_required && <span className="text-[11px] text-slate-400">(optional)</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!group.is_required && (
                    <button
                      type="button"
                      onClick={() => variant.select(group.id, null)}
                      className={`px-3 h-9 rounded-lg border text-sm font-medium transition-all ${
                        selectedId == null
                          ? 'border-[#2340D0] bg-[#2340D0]/5 text-[#2340D0] dark:border-[#4F6BEA] dark:text-[#4F6BEA]'
                          : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      None
                    </button>
                  )}
                  {group.values.map((v) => {
                    const isActive = selectedId === v.id;
                    const adj = adjustmentLabel(Number(v.price_adjustment) || 0);
                    const outOfStock = v.quantity !== null && v.quantity !== undefined && v.quantity <= 0;
                    if (outOfStock) {
                      return (
                        <button
                          key={v.id}
                          type="button"
                          disabled
                          className="flex items-center gap-1.5 pl-3 pr-3 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-sm font-medium text-slate-400 dark:text-slate-500 cursor-not-allowed line-through"
                          title="Out of stock"
                        >
                          <span>{v.label}</span>
                          <span className="text-[10px] font-bold no-underline px-1.5 py-0.5 rounded bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400" style={{ textDecoration: 'none' }}>
                            Out of Stock
                          </span>
                        </button>
                      );
                    }
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => variant.select(group.id, group.is_required ? v.id : isActive ? null : v.id)}
                        className={`flex items-center gap-1.5 pl-3 pr-3 h-9 rounded-lg border text-sm font-medium transition-all ${
                          isActive
                            ? 'border-[#2340D0] bg-[#2340D0] text-white shadow-sm dark:border-[#4F6BEA] dark:bg-[#4F6BEA]'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-200 hover:border-[#2340D0] hover:text-[#2340D0] dark:hover:border-[#4F6BEA]'
                        }`}
                      >
                        {v.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={v.image_url} alt={v.label} width={20} height={20} className="w-5 h-5 rounded object-cover -ml-1" loading="lazy" />
                        )}
                        {isActive && <Check className="w-3.5 h-3.5" />}
                        <span>{v.label}</span>
                        {adj && (
                          <span className={`text-xs font-bold ${isActive ? 'text-white/85' : Number(v.price_adjustment) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            {adj}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
