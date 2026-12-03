'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ShoppingCart,
  Check,
  PhoneCall,
  Clock,
  Bell,
  Heart,
  ArrowLeftRight,
  MessageCircle,
} from 'lucide-react';
import { Product } from '@/lib/types';
import { useCart } from '@/context/CartContext';
import { useProductVariant } from './ProductVariantContext';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { showToast } from '@/components/Toast';

// The buy/action block of the product page. It renders in the right-hand
// info column, directly under the Key Features box.
export default function ProductActionButtons({ product }: { product: Product }) {
  const { addToCart } = useCart();
  const variant = useProductVariant();
  const [added, setAdded] = useState(false);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [isCompared, setIsCompared] = useState(false);
  // Notify-me (restock / launch) interactive dialog state
  const [notifyKind, setNotifyKind] = useState<'restock' | 'launch' | null>(null);
  const [notifyContact, setNotifyContact] = useState('');
  const [notifySending, setNotifySending] = useState(false);
  const [notified, setNotified] = useState(false);

  const submitNotify = async () => {
    if (!notifyKind || notifySending) return;
    setNotifySending(true);
    try {
      const res = await fetch('/api/stock-notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: product.id, contact: notifyContact, kind: notifyKind }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not save your request. Please try again.', 'error');
        return;
      }
      setNotified(true);
      setNotifyKind(null);
      showToast(
        notifyKind === 'launch'
          ? `Done! We'll notify you at ${notifyContact} the moment "${product.name}" launches.`
          : `Done! We'll notify you at ${notifyContact} as soon as "${product.name}" is back in stock.`,
        'success'
      );
    } catch {
      showToast('Could not save your request. Please check your connection and try again.', 'error');
    } finally {
      setNotifySending(false);
    }
  };

  const regularPrice = Number(product.selling_price || 0);
  const rawDiscount = (product.discount_price !== null && product.discount_price !== undefined)
    ? Number(product.discount_price)
    : 0;
  const hasDiscount = !isNaN(rawDiscount) && rawDiscount > 0 && regularPrice > 0 && rawDiscount < regularPrice;
  const basePrice = hasDiscount ? rawDiscount : regularPrice;
  const variantAdjustment = variant?.totalAdjustment ?? 0;
  const currentPrice = Math.max(0, basePrice + variantAdjustment);
  const effectiveRegularPrice = hasDiscount ? regularPrice + variantAdjustment : regularPrice;

  const stockStatusStr = (product.stock_status || '').toLowerCase();
  const isCallForPrice = stockStatusStr.includes('call');
  const isPreOrder = stockStatusStr.includes('pre') || stockStatusStr.includes('book');
  const isOutOfStock = !isPreOrder && (
    stockStatusStr.includes('out') ||
    (product.total_stock !== undefined && Number(product.total_stock) === 0)
  );
  const isUpcoming = stockStatusStr.includes('upcoming') || stockStatusStr.includes('coming');

  useEffect(() => {
    try {
      const wl = JSON.parse(localStorage.getItem('corenix_wishlist') || '[]');
      setIsWishlisted(Array.isArray(wl) && wl.includes(product.id));
      const cmp = JSON.parse(localStorage.getItem('corenix_compare') || '[]');
      setIsCompared(Array.isArray(cmp) && cmp.includes(product.id));
    } catch (e) {}
  }, [product.id]);

  const buildCartItem = () => {
    const hasVariant = variant && variant.selectedVariants.length > 0;
    return {
      id: hasVariant ? `${product.id}-${variant.variantKey}` : product.id,
      name: hasVariant ? `${product.name} (${variant.optionsText})` : product.name,
      slug: product.slug,
      sku: hasVariant && variant.skuSuffix ? `${product.sku}-${variant.skuSuffix}` : product.sku,
      price: currentPrice,
      originalPrice: hasDiscount ? effectiveRegularPrice : undefined,
      image: variant?.activeImage || product.primary_image || '',
      warranty: product.warranty_period,
      specs: hasVariant ? variant.optionsText : undefined,
    };
  };

  const handleAddToCart = () => {
    addToCart(buildCartItem());
    setAdded(true);
    setTimeout(() => setAdded(false), 2500);
  };

  const handleBuyNow = () => {
    addToCart(buildCartItem());
    window.location.href = '/checkout';
  };

  const handleWishlistToggle = () => {
    const next = !isWishlisted;
    setIsWishlisted(next);
    try {
      const saved = JSON.parse(localStorage.getItem('corenix_wishlist') || '[]');
      localStorage.setItem('corenix_wishlist', JSON.stringify(
        next ? [...new Set([...saved, product.id])] : saved.filter((id: number) => id !== product.id)
      ));
    } catch (e) {}
  };

  const handleCompareToggle = () => {
    const next = !isCompared;
    setIsCompared(next);
    try {
      const saved = JSON.parse(localStorage.getItem('corenix_compare') || '[]');
      localStorage.setItem('corenix_compare', JSON.stringify(
        next ? [...new Set([...saved, product.id])] : saved.filter((id: number) => id !== product.id)
      ));
    } catch (e) {}
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Row 1: Wishlist + Add to Cart + Buy Now */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleWishlistToggle}
          className={`flex items-center gap-2 px-4 h-11 rounded-lg border font-semibold text-sm transition-all flex-shrink-0 ${
            isWishlisted
              ? 'border-rose-300 bg-rose-50 text-rose-600 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-400'
              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500'
          }`}
        >
          <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current text-rose-500' : ''}`} />
          <span>Add to Wishlist</span>
        </button>

        {isCallForPrice ? (
          <a
            href="tel:09600267364"
            className="flex-1 h-11 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <PhoneCall className="w-4 h-4" />
            <span>Call for Price</span>
          </a>
        ) : isOutOfStock ? (
          <button
            type="button"
            onClick={() => (notified ? undefined : setNotifyKind('restock'))}
            className={`flex-1 h-11 rounded-lg font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
              notified
                ? 'bg-emerald-600 text-white cursor-default'
                : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            {notified ? <Check className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
            <span>{notified ? "You're on the List" : 'Notify Me'}</span>
          </button>
        ) : isUpcoming ? (
          <button
            type="button"
            onClick={() => (notified ? undefined : setNotifyKind('launch'))}
            className="flex-1 h-11 rounded-lg bg-amber-500 hover:bg-amber-400 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <span>Notify on Release</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handleAddToCart}
              className={`flex-1 h-11 rounded-lg font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-sm ${
                added
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : isPreOrder
                  ? 'bg-purple-600 hover:bg-purple-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 text-white'
              }`}
            >
              {added ? <Check className="w-4 h-4" /> : isPreOrder ? <Clock className="w-4 h-4" /> : <ShoppingCart className="w-4 h-4" />}
              <span>{added ? 'Added!' : isPreOrder ? 'Pre-Order' : 'Add To Cart'}</span>
            </button>

            <button
              type="button"
              onClick={handleBuyNow}
              className="flex-1 h-11 rounded-lg bg-[#B8400A] hover:bg-[#93340D] active:bg-[#772D0F] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <span>{isPreOrder ? 'Book Now' : 'Buy Now'}</span>
            </button>
          </>
        )}
      </div>

      {/* Row 2: Contact Options */}
      <div className="flex gap-2">
        <a
          href="https://m.me/corenixbd"
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 h-10 rounded-full border border-[#1877F2] text-[#1877F2] dark:border-blue-500 dark:text-blue-400 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-[#1877F2]/5 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Via Messenger</span>
        </a>
        <a
          href="tel:09600267364"
          className="flex-1 h-10 rounded-full border border-purple-400 text-purple-600 dark:border-purple-500 dark:text-purple-400 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-purple-50 dark:hover:bg-purple-950/20 transition-colors"
        >
          <PhoneCall className="w-4 h-4" />
          <span>Via Hotline Call</span>
        </a>
        <a
          href="https://wa.me/8809600267364"
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 h-10 rounded-full border border-[#25D366] text-[#25D366] dark:border-emerald-500 dark:text-emerald-400 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 transition-colors"
        >
          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
          </svg>
          <span>Via WhatsApp</span>
        </a>
      </div>

      {/* Compare toggle row */}
      <button
        type="button"
        onClick={handleCompareToggle}
        className={`flex items-center gap-2 text-xs font-medium transition-colors self-start ${
          isCompared
            ? 'text-[#2340D0] dark:text-[#4F6BEA]'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
        }`}
      >
        <ArrowLeftRight className="w-3.5 h-3.5" />
        <span>{isCompared ? 'Remove from Compare' : 'Add to Compare'}</span>
      </button>

      {/* PC Builder link */}
      {!!product.is_pc_builder && !isOutOfStock && (
        <Link
          href={`/pc-builder?select=${product.pc_builder_component}&pid=${product.id}`}
          className="w-full py-2.5 px-4 rounded-lg border border-[#2340D0]/30 dark:border-[#4F6BEA]/30 bg-[#2340D0]/5 dark:bg-[#4F6BEA]/5 text-[#2340D0] dark:text-[#4F6BEA] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#2340D0]/10 transition-colors"
        >
          <span>Add to Custom PC Build ({product.pc_builder_component?.toUpperCase()})</span>
        </Link>
      )}

      {/* Notify-me dialog (restock / launch) — the request is really saved */}
      {notifyKind &&
        createPortal(
          <div className="fixed inset-0 z-[125] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" onClick={() => !notifySending && setNotifyKind(null)} />
            <div className="relative w-full max-w-sm rounded-2xl bg-white dark:bg-navy-900 shadow-2xl border border-slate-200 dark:border-slate-700 p-5">
              <button
                type="button"
                onClick={() => setNotifyKind(null)}
                className="absolute top-3 right-3 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 mb-1.5">
                <Bell className="w-5 h-5 text-[#2340D0] dark:text-[#4F6BEA]" />
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {notifyKind === 'launch' ? 'Notify on Release' : 'Notify Me When Available'}
                </h3>
              </div>
              <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {notifyKind === 'launch' ? (
                  <>Enter your email or mobile number and we'll let you know the moment <strong className="text-slate-700 dark:text-slate-200">{product.name}</strong> launches.</>
                ) : (
                  <>Enter your email or mobile number and we'll let you know as soon as <strong className="text-slate-700 dark:text-slate-200">{product.name}</strong> is back in stock.</>
                )}
              </p>
              <input
                autoFocus
                value={notifyContact}
                onChange={(e) => setNotifyContact(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitNotify(); }}
                placeholder="Email or mobile number"
                className="mt-3 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-950 px-3 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-[#2340D0]"
              />
              <button
                type="button"
                disabled={notifySending || notifyContact.trim().length < 5}
                onClick={() => void submitNotify()}
                className="mt-3 w-full h-11 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
              >
                {notifySending ? 'Saving…' : 'Notify Me'}
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
