<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Billing\PlaySubscriptions;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Google Play Real-time developer notifications (Pub/Sub push subscription).
 * Push endpoint: https://<api>/api/webhooks/google-play?secret=<GOOGLE_PLAY_RTDN_SECRET>
 */
class PlayWebhookController extends Controller
{
    public function __invoke(Request $request, PlaySubscriptions $subs): Response
    {
        $secret = (string) config('services.google_play.rtdn_secret');
        if ($secret === '' || ! hash_equals($secret, (string) $request->query('secret'))) {
            abort(403);
        }
        $data = json_decode((string) base64_decode((string) $request->input('message.data'), true), true);
        $token = $data['subscriptionNotification']['purchaseToken'] ?? null;
        if (is_string($token) && $token !== '') {
            try {
                $subs->refresh($token);
            } catch (\RuntimeException $e) {
                report($e);

                return response('retry', 500); // Pub/Sub retries
            }
        }

        return response()->noContent(); // test notifications and unknown types are acknowledged
    }
}
