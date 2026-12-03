import { permanentRedirect } from 'next/navigation';
import { getRedirectTarget } from '@/lib/redirects';

interface Props {
  params: Promise<{ slug: string }>;
}

// Product URLs moved from /product/<slug> to /<slug> (root level).
// Every old link permanently redirects to the new address — or to the
// admin-chosen target when this product was deleted/archived.
export default async function OldProductUrlRedirect({ params }: Props) {
  const { slug } = await params;
  const target = await getRedirectTarget(slug);
  permanentRedirect(target || `/${slug}`);
}
