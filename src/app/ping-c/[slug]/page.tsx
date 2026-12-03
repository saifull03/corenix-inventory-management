import { queryOne } from '@/lib/db';
import type { Metadata } from 'next';

export const revalidate = 120;

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `ping-c ${slug}` };
}

// NOTE: searchParams is only touched inside the 'cat' branch, via the
// props object — never destructured at the top.
export default async function PingC(props: Props) {
  const { slug } = await props.params;
  if (slug === 'cat') {
    const sp = await props.searchParams;
    return <div>ping-c cat branch q={String(sp.q || '')} rendered: {new Date().toISOString()}</div>;
  }
  const row = await queryOne<any>(`SELECT name FROM products WHERE slug = ? AND status = 'published'`, [slug]);
  return <div>ping-c product: {row?.name || 'none'} rendered: {new Date().toISOString()}</div>;
}
