// Global admin event alerts.
//
// Any admin action can fire a short event alert after its work is saved:
//   adminAlert({ type: 'success', title: 'Product updated' })
// The AdminEventAlerts component (mounted in the admin layout) listens for
// these events and shows the animated toast. Live server events (new
// orders, stock alerts) are surfaced through the same toasts by the
// watcher's polling of /api/admin/notifications — the event-driven
// equivalent of a socket feed for this serverless deployment.

export type AdminAlertType = 'success' | 'error' | 'warning' | 'info' | 'order' | 'stock';

export interface AdminAlertDetail {
  type: AdminAlertType;
  title: string;
  message?: string;
  link?: string;
  duration?: number;
}

export const ADMIN_ALERT_EVENT = 'corenix:admin-alert';

export function adminAlert(detail: AdminAlertDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AdminAlertDetail>(ADMIN_ALERT_EVENT, { detail }));
}
