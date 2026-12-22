<?php

namespace App\Services\Billing;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Google Play Developer API (subscriptionsv2) with a service account — no SDK needed.
 * The phone never decides if it is paid: we read the purchase from Google and trust only that.
 */
class GooglePlay
{
    private const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/';

    public function configured(): bool
    {
        return (bool) $this->credentials();
    }

    /** subscriptionsv2.get — https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get */
    public function subscription(string $purchaseToken): array
    {
        $res = Http::timeout(10)->withToken($this->accessToken())
            ->get(self::API.$this->package().'/purchases/subscriptionsv2/tokens/'.rawurlencode($purchaseToken));
        if ($res->status() === 404 || $res->status() === 410) {
            throw new RuntimeException('purchase_not_found');
        }
        if (! $res->successful()) {
            throw new RuntimeException('google_play_error_'.$res->status());
        }

        return $res->json();
    }

    /** Unacknowledged purchases are refunded by Google after 3 days. */
    public function acknowledge(string $productId, string $purchaseToken): void
    {
        Http::timeout(10)->withToken($this->accessToken())
            ->post(self::API.$this->package().'/purchases/subscriptions/'.rawurlencode($productId).'/tokens/'.rawurlencode($purchaseToken).':acknowledge', (object) [])
            ->throw();
    }

    public function package(): string
    {
        return (string) config('services.google_play.package');
    }

    private function credentials(): ?array
    {
        $raw = (string) config('services.google_play.service_account_json');
        if ($raw === '') {
            return null;
        }
        $json = is_file($raw) ? file_get_contents($raw) : $raw; // path or inline JSON
        $c = json_decode((string) $json, true);

        return is_array($c) && isset($c['client_email'], $c['private_key']) ? $c : null;
    }

    private function accessToken(): string
    {
        return Cache::remember('google_play.access_token', 3000, function () {
            $c = $this->credentials() ?? throw new RuntimeException('google_play_not_configured');
            $now = time();
            $b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
            $unsigned = $b64(json_encode(['alg' => 'RS256', 'typ' => 'JWT'])).'.'.$b64(json_encode([
                'iss' => $c['client_email'],
                'scope' => 'https://www.googleapis.com/auth/androidpublisher',
                'aud' => $c['token_uri'] ?? 'https://oauth2.googleapis.com/token',
                'iat' => $now,
                'exp' => $now + 3600,
            ]));
            if (! openssl_sign($unsigned, $sig, $c['private_key'], OPENSSL_ALGO_SHA256)) {
                throw new RuntimeException('google_play_bad_key');
            }
            $res = Http::asForm()->timeout(10)->post($c['token_uri'] ?? 'https://oauth2.googleapis.com/token', [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $unsigned.'.'.$b64($sig),
            ])->throw();

            return (string) $res->json('access_token');
        });
    }
}
