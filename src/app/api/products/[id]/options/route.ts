import { NextRequest, NextResponse } from 'next/server';
import { queryOne } from '@/lib/db';
import { getProductOptions, replaceProductOptions, validateProductOptions } from '@/lib/product-options';
import { logAudit } from '@/lib/audit';
import { revalidateStorefront } from '@/lib/revalidate-storefront';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return NextResponse.json({ error: 'Invalid product ID' }, { status: 400 });
    }
    const options = await getProductOptions(productId);
    return NextResponse.json({ success: true, options });
  } catch (error: any) {
    console.error('Get product options error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load options' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: RouteContext) {
  try {
    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return NextResponse.json({ error: 'Invalid product ID' }, { status: 400 });
    }
    const product = await queryOne<any>(`SELECT id, name, slug FROM products WHERE id = ?`, [productId]);
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    const body = await req.json().catch(() => ({}));
    const validated = validateProductOptions(body?.options);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }
    await replaceProductOptions(productId, validated.groups);
    try {
      await logAudit({
        module: 'Catalogue',
        action: 'Edit Product Options',
        recordId: productId,
        newData: { name: product.name, optionGroups: validated.groups.length },
      });
    } catch (e) {}
    revalidateStorefront([product.slug]);
    const options = await getProductOptions(productId);
    return NextResponse.json({ success: true, options });
  } catch (error: any) {
    console.error('Save product options error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save options' }, { status: 500 });
  }
}
