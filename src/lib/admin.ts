/**
 * Meelo moderators: receive reports (in-app notifications) and can review them
 * at /admin/reports. Keep in sync with isAdmin() in firestore.rules.
 * (Firebase user IDs are not secret.)
 */
export const ADMIN_UIDS = [
  "R3NVeu85UrXfYEuWmxN1px0FHp93", // snikhilesh694@gmail.com
];

export function isAdminUid(uid: string | null | undefined): boolean {
  return !!uid && ADMIN_UIDS.includes(uid);
}
