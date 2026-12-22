// Google Play Billing (expo-iap / OpenIAP). Grant happens only after the server verifies the token with Google.
import {
  endConnection, fetchProducts, finishTransaction, getAvailablePurchases, initConnection,
  purchaseErrorListener, purchaseUpdatedListener, requestPurchase, type Purchase,
} from 'expo-iap';
import { Platform } from 'react-native';

import { verifyPlayPurchase } from './api';
import { getState } from './store';

export type Plan = 'basic' | 'pro';
export const billingReady = () => Platform.OS === 'android' && getState().config.billing?.provider === 'play';

let connected: Promise<unknown> | null = null;
const connect = () => (connected ??= initConnection().catch((e) => { connected = null; throw e; }));

async function settle(p: Purchase) {
  const token = p.purchaseToken;
  if (!token) return;
  await verifyPlayPurchase(token, p.productId); // throws if Google says it is not valid
  await finishTransaction({ purchase: p, isConsumable: false }); // acknowledge (server also does)
}

/** Opens the Play purchase sheet; resolves when the server has granted the plan. */
export async function buyPlan(plan: Plan): Promise<'done' | 'cancelled'> {
  const sku = getState().config.billing?.products[plan];
  if (!billingReady() || !sku) throw new Error('billing-off');
  await connect();
  const [product] = (await fetchProducts({ skus: [sku], type: 'subs' })) as unknown as { subscriptionOffers?: { offerTokenAndroid?: string | null }[] }[];
  const offerToken = product?.subscriptionOffers?.find((o) => o.offerTokenAndroid)?.offerTokenAndroid;
  if (!offerToken) throw new Error('product-unavailable');

  return new Promise((resolve, reject) => {
    const ok = purchaseUpdatedListener((p) => {
      if (p.productId !== sku) return;
      settle(p).then(() => { cleanup(); resolve('done'); }, (e) => { cleanup(); reject(e); });
    });
    const err = purchaseErrorListener((e) => {
      cleanup();
      if (String(e.code).toLowerCase().includes('cancel')) resolve('cancelled');
      else reject(new Error(e.message || 'purchase-failed'));
    });
    const cleanup = () => { ok.remove(); err.remove(); };
    requestPurchase({
      type: 'subs',
      request: { google: { skus: [sku], subscriptionOffers: [{ sku, offerToken }], obfuscatedAccountId: getState().billingAccountId ?? null } },
    }).catch((e: Error) => { cleanup(); reject(e); });
  });
}

/** App start: finish purchases that went through while the app was killed / offline. */
export async function restorePurchases() {
  if (!billingReady() || !getState().token) return;
  try {
    await connect();
    const list = await getAvailablePurchases();
    for (const p of list) await settle(p).catch(() => {});
  } catch { /* store unavailable: try next launch */ }
}

export function closeBilling() { connected = null; endConnection().catch(() => {}); }
