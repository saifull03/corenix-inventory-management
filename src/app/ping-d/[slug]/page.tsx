import { queryOne } from '@/lib/db';

export const revalidate = 120;

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function PingD({ params }: Props) {
  const { slug } = await params;
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return <div>ping-d product: {row?.name || 'none'} rendered: {new Date().toISOString()}</div>;
}
