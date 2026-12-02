'use client';

import React, { createContext, useContext, useMemo, useState } from 'react';

export interface VariantOptionValue {
  id: number;
  label: string;
  price_adjustment: number;
  quantity?: number | null;
  sku_suffix?: string | null;
  image_url?: string | null;
}

export interface VariantOptionGroup {
  id: number;
  name: string;
  is_required: boolean;
  values: VariantOptionValue[];
}

export interface SelectedVariant {
  group: VariantOptionGroup;
  value: VariantOptionValue;
}

interface ProductVariantContextType {
  options: VariantOptionGroup[];
  selected: Record<number, number | null>; // groupId -> valueId
  select: (groupId: number, valueId: number | null) => void;
  selectedVariants: SelectedVariant[];
  totalAdjustment: number;
  activeImage: string | null;
  optionsText: string;
  variantKey: string;
  skuSuffix: string;
}

const ProductVariantContext = createContext<ProductVariantContextType | null>(null);

export function ProductVariantProvider({
  options,
  children,
}: {
  options: VariantOptionGroup[];
  children: React.ReactNode;
}) {
  const [selected, setSelected] = useState<Record<number, number | null>>(() => {
    const init: Record<number, number | null> = {};
    for (const g of options) {
      // Default to the first in-stock value (quantity 0 = out of stock)
      const firstAvailable = g.values.find((v) => v.quantity === null || v.quantity === undefined || v.quantity > 0);
      init[g.id] = g.is_required && firstAvailable ? firstAvailable.id : null;
    }
    return init;
  });

  const select = (groupId: number, valueId: number | null) => {
    setSelected((prev) => ({ ...prev, [groupId]: valueId }));
  };

  const value = useMemo<ProductVariantContextType>(() => {
    const selectedVariants: SelectedVariant[] = [];
    for (const g of options) {
      const vid = selected[g.id];
      if (vid == null) continue;
      const v = g.values.find((x) => x.id === vid);
      if (v) selectedVariants.push({ group: g, value: v });
    }
    const totalAdjustment = selectedVariants.reduce((sum, s) => sum + (Number(s.value.price_adjustment) || 0), 0);
    const withImage = selectedVariants.find((s) => s.value.image_url);
    return {
      options,
      selected,
      select,
      selectedVariants,
      totalAdjustment,
      activeImage: withImage?.value.image_url ?? null,
      optionsText: selectedVariants.map((s) => `${s.group.name}: ${s.value.label}`).join(' · '),
      variantKey: selectedVariants.map((s) => s.value.id).join('-'),
      skuSuffix: selectedVariants.map((s) => s.value.sku_suffix).filter(Boolean).join('-'),
    };
  }, [options, selected]);

  return <ProductVariantContext.Provider value={value}>{children}</ProductVariantContext.Provider>;
}

export function useProductVariant(): ProductVariantContextType | null {
  return useContext(ProductVariantContext);
}
