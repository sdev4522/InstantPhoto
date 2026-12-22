<?php

namespace App\Services\Billing;

use App\Models\AppConfig;
use App\Models\Payment;
use App\Models\Subscription;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Turns a Google Play purchase (as Google reports it) into our Subscription + Payment rows. */
class PlaySubscriptions
{
    private const LIVE = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'];

    public function __construct(private readonly GooglePlay $play) {}

    public function planFor(string $productId): ?string
    {
        return array_search($productId, (array) config('services.google_play.products'), true) ?: null;
    }

    /** Called from the app after a purchase (and on restore). Idempotent per purchase token. */
    public function verify(User $user, string $token, string $productId): Subscription
    {
        $plan = $this->planFor($productId) ?? throw new RuntimeException('unknown_product');
        $taken = Subscription::query()->where('play_purchase_token', $token)->where('user_id', '!=', $user->id)->exists();
        if ($taken) {
            throw new RuntimeException('token_belongs_to_other_account');
        }
        $g = $this->play->subscription($token);
        $line = collect($g['lineItems'] ?? [])->firstWhere('productId', $productId) ?? throw new RuntimeException('product_mismatch');
        // Purchase made in the app carries our account id; a token copied from another account would not match.
        $owner = $g['externalAccountIdentifiers']['obfuscatedExternalAccountId'] ?? null;
        if ($owner !== null && ! hash_equals(self::accountId($user), $owner)) {
            throw new RuntimeException('account_mismatch');
        }
        if (! in_array($g['subscriptionState'] ?? '', self::LIVE, true)) {
            throw new RuntimeException('not_active');
        }

        $sub = $this->apply($user, $plan, $token, $g, $line);
        if (($g['acknowledgementState'] ?? '') === 'ACKNOWLEDGEMENT_STATE_PENDING') {
            $this->play->acknowledge($productId, $token);
        }

        return $sub;
    }

    /** Real-time developer notification: re-read the token from Google and update what we have. */
    public function refresh(string $token): ?Subscription
    {
        $sub = Subscription::query()->where('play_purchase_token', $token)->latest('id')->first();
        if ($sub === null) {
            return null; // app has not verified it yet; verify() will pick it up
        }
        $g = $this->play->subscription($token);
        $line = collect($g['lineItems'] ?? [])->first();

        return $line ? $this->apply($sub->user, $sub->plan, $token, $g, $line) : $sub;
    }

    public static function accountId(User $user): string
    {
        return hash_hmac('sha256', 'user:'.$user->id, (string) config('app.key'));
    }

    private function apply(User $user, string $plan, string $token, array $g, array $line): Subscription
    {
        $expiry = isset($line['expiryTime']) ? Carbon::parse($line['expiryTime']) : now()->addMonth();
        $state = $g['subscriptionState'] ?? '';
        $status = in_array($state, self::LIVE, true) && $expiry->isFuture() ? 'active' : ($state === 'SUBSCRIPTION_STATE_ON_HOLD' || $state === 'SUBSCRIPTION_STATE_PAUSED' ? 'paused' : 'expired');

        return DB::transaction(function () use ($user, $plan, $token, $g, $expiry, $status) {
            $sub = Subscription::query()->where('play_purchase_token', $token)->lockForUpdate()->first();
            if ($sub === null) {
                Subscription::query()->where('user_id', $user->id)->where('status', 'active')->update(['status' => 'expired', 'ends_at' => now()]);
                $sub = new Subscription(['user_id' => $user->id, 'plan' => $plan, 'play_purchase_token' => $token, 'starts_at' => isset($g['startTime']) ? Carbon::parse($g['startTime']) : now()]);
            }
            $sub->fill(['status' => $status, 'ends_at' => $expiry])->save();

            // One Payment row per Google order (first purchase + every renewal).
            $orderId = $g['latestOrderId'] ?? null;
            if ($orderId && ! Payment::query()->where('gateway_payment_id', $orderId)->exists()) {
                Payment::query()->create([
                    'user_id' => $user->id,
                    'amount' => AppConfig::getInt("price_{$plan}", $plan === 'pro' ? 199 : 99),
                    'currency' => 'INR',
                    'method' => 'play_store',
                    'plan' => $plan,
                    'gateway_payment_id' => $orderId,
                    'status' => 'paid',
                    'invoice_no' => 'TP-'.now()->format('Ym').'-'.strtoupper(Str::random(6)),
                ]);
            }

            return $sub;
        });
    }
}
