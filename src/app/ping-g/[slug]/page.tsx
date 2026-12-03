import { queryOne } from '@/lib/db';

export const dynamic = 'force-static';

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function PingG({ params }: Props) {
  const { slug } = await params;
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return <div>ping-g product: {row?.name || 'none'} rendered: {new Date().toISOString()}</div>;
}
