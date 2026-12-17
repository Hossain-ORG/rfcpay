/**
 * Keeps tab changes instant. Draws nothing: the admin shell in layout.tsx stays mounted and each tab
 * has its own skeleton, and on /admin/login a panel-shaped placeholder would be wrong.
 */
export default function AdminLoading() {
  return null;
}
