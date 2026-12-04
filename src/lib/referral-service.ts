import { doc, getDoc, setDoc, updateDoc, increment } from "firebase/firestore";
import { db } from "./firebase";

export type UserTier = "basic" | "premium";

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  tier: UserTier;
  referralCode: string;
  referredBy: string | null;
  referralCount: number;
  premiumUnlockedAt: string | null;
  createdAt: string;
  /** Users this person blocked (their messages and activities are hidden). */
  blockedUsers?: { id: string; name: string }[];
}

/**
 * Generate a unique referral code (MEELO-XXXX format)
 */
function generateReferralCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MEELO-${code}`;
}

/**
 * Get or create user profile in Firestore
 */
export async function getOrCreateUserProfile(
  uid: string,
  displayName: string,
  email: string,
  photoURL: string | null,
  referredByCode?: string
): Promise<UserProfile> {
  const userRef = doc(db, "users", uid);
  const userSnap = await getDoc(userRef);

  if (userSnap.exists()) {
    return userSnap.data() as UserProfile;
  }

  // New user — create profile
  let referralCode = generateReferralCode();

  // Ensure unique code
  let attempts = 0;
  while (attempts < 5) {
    const taken = (await getDoc(doc(db, "referralCodes", referralCode))).exists();
    if (!taken) break;
    referralCode = generateReferralCode();
    attempts++;
  }

  // Validate referral code if provided
  let validReferredBy: string | null = null;
  if (referredByCode && referredByCode.trim()) {
    const referrer = await findUserByReferralCode(referredByCode.trim().toUpperCase());
    if (referrer && referrer.uid !== uid) {
      validReferredBy = referredByCode.trim().toUpperCase();
      // Credit the referrer (best effort — never block signup on it)
      await incrementReferralCount(referrer.uid).catch(() => {});
    }
  }

  const profile: UserProfile = {
    uid,
    displayName,
    email,
    photoURL,
    tier: "basic",
    referralCode,
    referredBy: validReferredBy,
    referralCount: 0,
    premiumUnlockedAt: null,
    createdAt: new Date().toISOString(),
  };

  await setDoc(userRef, profile);
  await setDoc(doc(db, "referralCodes", referralCode), { uid }).catch(() => {});
  return profile;
}

/**
 * Referral codes live in their own collection (referralCodes/{code} → {uid}) so
 * nobody needs to list or read other users' profiles. Profiles created before
 * this change are indexed the next time their owner opens the app.
 */
export async function ensureReferralCodeIndexed(profile: UserProfile): Promise<void> {
  if (!profile.referralCode) return;
  const ref = doc(db, "referralCodes", profile.referralCode);
  try {
    if (!(await getDoc(ref)).exists()) await setDoc(ref, { uid: profile.uid });
  } catch {
    /* offline or not permitted — try again next time */
  }
}

/**
 * Find who owns a referral code (only their user id is revealed).
 */
export async function findUserByReferralCode(code: string): Promise<{ uid: string } | null> {
  const snap = await getDoc(doc(db, "referralCodes", code));
  if (!snap.exists()) return null;
  const uid = snap.data().uid;
  return typeof uid === "string" ? { uid } : null;
}

/**
 * Increment referral count and check for premium upgrade
 */
async function incrementReferralCount(uid: string): Promise<void> {
  const userRef = doc(db, "users", uid);
  await updateDoc(userRef, {
    referralCount: increment(1),
  });

  // Unlock premium at 3 referrals. The security rules only allow this upgrade
  // once the referrer really has 3+ referrals (and don't let us read their
  // profile), so just attempt it and ignore a refusal.
  try {
    const userSnap = await getDoc(userRef);
    const data = userSnap.data() as UserProfile | undefined;
    if (!data || data.referralCount < 3 || data.tier !== "basic") return;
  } catch {
    /* can't read another user's profile under the rules — let the rules decide */
  }
  await updateDoc(userRef, {
    tier: "premium",
    premiumUnlockedAt: new Date().toISOString(),
  }).catch(() => {});
}

/**
 * Get user profile from Firestore
 */
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const userRef = doc(db, "users", uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) return null;
  return userSnap.data() as UserProfile;
}

/**
 * Check if user has premium access
 */
export function isPremium(profile: UserProfile | null): boolean {
  if (!profile) return false;
  return profile.tier === "premium";
}

/**
 * Get referral progress (x out of 3)
 */
export function getReferralProgress(profile: UserProfile | null): {
  count: number;
  needed: number;
  isComplete: boolean;
} {
  const count = profile?.referralCount || 0;
  return {
    count: Math.min(count, 3),
    needed: 3,
    isComplete: count >= 3,
  };
}
