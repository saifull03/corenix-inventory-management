import { queryOne } from '@/lib/db';
import type { Metadata } from 'next';

export const revalidate = 120;

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return { title: `ping-e ${row?.name || slug}` };
}

export default async function PingE({ params }: Props) {
  const { slug } = await params;
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return <div>ping-e product: {row?.name || 'none'} rendered: {new Date().toISOString()}</div>;
}
