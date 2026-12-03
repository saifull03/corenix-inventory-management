import { queryOne } from '@/lib/db';
import type { Metadata } from 'next';

export const revalidate = 120;

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `ping-b ${slug}` };
}

export default async function PingB({ params, searchParams }: Props) {
  const { slug } = await params;
  if (slug === 'cat') {
    const sp = await searchParams;
    return <div>ping-b cat branch q={String(sp.q || '')} rendered: {new Date().toISOString()}</div>;
  }
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return <div>ping-b product: {row?.name || 'none'} rendered: {new Date().toISOString()}</div>;
}
