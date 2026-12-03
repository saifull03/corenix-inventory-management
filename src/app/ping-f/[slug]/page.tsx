export const revalidate = 120;

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function PingF({ params }: Props) {
  const { slug } = await params;
  return <div>ping-f slug: {slug} rendered: {new Date().toISOString()}</div>;
}
