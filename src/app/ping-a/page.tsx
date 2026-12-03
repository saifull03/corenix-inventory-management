import { queryOne } from '@/lib/db';

export const revalidate = 120;

export default async function PingA() {
  const row = await queryOne<any>(`SELECT NOW() as now`);
  return <div>ping-a db-now: {String(row?.now)} rendered: {new Date().toISOString()}</div>;
}
