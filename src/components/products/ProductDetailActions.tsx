'use client';

import React, { useState, useEffect } from 'react';
import { Maximize2 } from 'lucide-react';
import { Product } from '@/lib/types';
import { useProductVariant } from './ProductVariantContext';

interface Props {
  product: Product;
  allImages?: Array<{ image_url: string; alt_text?: string; is_primary: boolean }>;
  // Images attached to product options (e.g. a color variation photo). They
  // are added to the gallery alongside the product's own photos.
  optionImages?: string[];
}

// Left column of the product page: the photo gallery — main photo on top,
// all photos (product photos + option photos) as thumbnails underneath.
// The buy/action buttons live in ProductActionButtons (right column).
// Selecting an option with its own image shows that image as the main
// photo; clicking any thumbnail shows that photo instead.
export default function ProductDetailActions({ product, allImages = [], optionImages = [] }: Props) {
  const variant = useProductVariant();
  // '' means "no thumbnail clicked" — fall back to the option photo / primary
  const [selectedImage, setSelectedImage] = useState<string>('');
  const [isZoomed, setIsZoomed] = useState(false);

  const productImages = allImages.length > 0 ? allImages : (
    product.primary_image ? [{ image_url: product.primary_image, is_primary: true }] : []
  );
  const seen = new Set(productImages.map((img) => img.image_url));
  const extraOptionImages = optionImages.filter((url) => url && !seen.has(url));
  const images = [
    ...productImages,
    ...extraOptionImages.map((url) => ({ image_url: url, alt_text: 'Option photo', is_primary: false })),
  ];

  // When the customer picks an option, its photo takes over the main view
  useEffect(() => {
    setSelectedImage('');
  }, [variant?.activeImage]);

  const displayImage = selectedImage || variant?.activeImage || images[0]?.image_url || '';

  return (
    <div className="flex flex-col gap-3">
      {/* ── Main Photo ── */}
      <div
        className="relative w-full aspect-square rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden cursor-zoom-in group"
        onClick={() => setIsZoomed(true)}
      >
        {/* Earn Points ribbon */}
        <div className="absolute -left-8 top-6 w-32 flex items-center justify-center z-10 pointer-events-none" style={{ transform: 'rotate(-45deg)' }}>
          <div className="bg-[#B8400A] text-white font-bold text-[9px] tracking-wider uppercase py-1 px-6 shadow-md whitespace-nowrap">
            EARN 200 POINTS
          </div>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={displayImage || 'https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=800&q=80'}
          alt={product.name}
          width={800}
          height={800}
          className="w-4/5 h-4/5 object-contain group-hover:scale-105 transition-transform duration-300"
          decoding="async"
        />

        {/* Zoom button */}
        <button
          type="button"
          className="absolute bottom-3 right-3 w-8 h-8 rounded-lg bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white shadow-sm"
          onClick={(e) => { e.stopPropagation(); setIsZoomed(true); }}
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* ── Thumbnails under the main photo (product photos + option photos) ── */}
      {images.length > 1 && (
        <div className="flex gap-2 flex-wrap">
          {images.map((img, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSelectedImage(img.image_url)}
              className={`w-[72px] h-[72px] rounded-lg border-2 overflow-hidden bg-white dark:bg-slate-900 flex items-center justify-center transition-all ${
                displayImage === img.image_url
                  ? 'border-[#2340D0] dark:border-[#4F6BEA]'
                  : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={img.image_url}
                alt={img.alt_text || product.name}
                width={72}
                height={72}
                className="w-full h-full object-contain p-1"
                loading="lazy"
                decoding="async"
              />
            </button>
          ))}
        </div>
      )}

      {/* Zoom Lightbox */}
      {isZoomed && (
        <div
          className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setIsZoomed(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={displayImage || ''}
            alt={product.name}
            width={1200}
            height={1200}
            className="max-h-[90vh] max-w-[90vw] object-contain bg-white rounded-xl p-4"
            loading="lazy"
            decoding="async"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
