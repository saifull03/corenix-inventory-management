import { permanentRedirect } from 'next/navigation';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// Category URLs moved from /category/<slug> to /categories/<slug>.
// Old links permanently redirect, keeping any filters (?brand=, ?sort=, …).
export default async function OldCategoryUrlRedirect({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const qs = new URLSearchParams();
  Object.entries(sp || {}).forEach(([k, v]) => {
    if (Array.isArray(v)) v.forEach((x) => qs.append(k, x));
    else if (v !== undefined) qs.set(k, v);
  });
  const q = qs.toString();
  permanentRedirect(`/categories/${slug}${q ? `?${q}` : ''}`);
}
