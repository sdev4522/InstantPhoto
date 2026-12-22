<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppConfig;
use App\Models\Payment;
use App\Models\Subscription;
use App\Services\Billing\PlaySubscriptions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SubscriptionController extends Controller
{
    public function create(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'plan' => ['required', 'in:basic,pro'],
            'method' => ['nullable', 'in:razorpay,play_store'],
        ]);

        $user = $request->user();
        $plan = $validated['plan'];
        $method = $validated['method'] ?? 'razorpay';
        $amount = AppConfig::getInt("price_{$plan}", $plan === 'pro' ? 199 : 99);

        $orderRef = 'stub_order_'.Str::random(16);

        $payment = Payment::query()->create([
            'user_id' => $user->id,
            'amount' => $amount,
            'currency' => 'INR',
            'method' => $method,
            'plan' => $plan,
            'gateway_payment_id' => $orderRef,
            'status' => 'pending',
        ]);

        return response()->json([
            'payment_id' => $payment->id,
            'plan' => $plan,
            'amount' => $amount,
            'currency' => 'INR',
            'method' => $method,
            'order_id' => $orderRef,
            'driver' => config('turantphoto.payment_driver', 'stub'),
            'message' => 'Payment order created (Phase 4 will attach live gateway credentials).',
        ], 201);
    }

    public function verify(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'plan' => ['required', 'in:basic,pro'],
            'method' => ['nullable', 'in:razorpay,play_store'],
            'payment_id' => ['nullable', 'integer'],
            'razorpay_payment_id' => ['nullable', 'string', 'max:128'],
            'razorpay_order_id' => ['nullable', 'string', 'max:128'],
            'razorpay_signature' => ['nullable', 'string', 'max:256'],
            'play_purchase_token' => ['nullable', 'string', 'max:512'],
        ]);

        // Google Play Billing: the only path that grants a plan in production.
        if (config('turantphoto.payment_driver') === 'play') {
            $p = $request->validate(['purchase_token' => ['required', 'string', 'max:255'], 'product_id' => ['required', 'string', 'max:100']]);
            try {
                $sub = app(PlaySubscriptions::class)->verify($request->user(), $p['purchase_token'], $p['product_id']);
            } catch (\RuntimeException $e) {
                report($e);

                return response()->json(['message' => 'Payment could not be verified.', 'error' => $e->getMessage()], 422);
            }

            return response()->json(['ok' => true, 'plan' => $sub->plan, 'subscription' => $sub, 'quota_balance' => $request->user()->quotaBalance()]);
        }

        // The stub marks payments paid without any gateway proof: dev/staging only, never production.
        if (config('turantphoto.payment_driver') !== 'stub' || app()->environment('production')) {
            return response()->json([
                'message' => 'Live payment verification is not configured yet (Phase 4).',
                'error' => 'payment_gateway_unconfigured',
            ], 501);
        }

        $user = $request->user();
        $plan = $validated['plan'];
        $method = $validated['method'] ?? 'razorpay';
        $amount = AppConfig::getInt("price_{$plan}", $plan === 'pro' ? 199 : 99);

        $subscription = DB::transaction(function () use ($user, $plan, $method, $amount, $validated): Subscription {
            $payment = null;
            if (! empty($validated['payment_id'])) {
                $payment = Payment::query()
                    ->where('id', $validated['payment_id'])
                    ->where('user_id', $user->id)
                    ->first();
            }

            $invoiceNo = 'TP-'.now()->format('Ym').'-'.strtoupper(Str::random(6));
            $gatewayId = $validated['razorpay_payment_id']
                ?? $validated['play_purchase_token']
                ?? 'stub_pay_'.Str::random(12);

            if ($payment !== null) {
                $payment->update([
                    'status' => 'paid',
                    'gateway_payment_id' => $gatewayId,
                    'invoice_no' => $payment->invoice_no ?: $invoiceNo,
                ]);
            } else {
                Payment::query()->create([
                    'user_id' => $user->id,
                    'amount' => $amount,
                    'currency' => 'INR',
                    'method' => $method,
                    'plan' => $plan,
                    'gateway_payment_id' => $gatewayId,
                    'status' => 'paid',
                    'invoice_no' => $invoiceNo,
                ]);
            }

            Subscription::query()
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->update(['status' => 'expired']);

            return Subscription::query()->create([
                'user_id' => $user->id,
                'plan' => $plan,
                'status' => 'active',
                'starts_at' => now(),
                'ends_at' => now()->addMonth(),
                'razorpay_subscription_id' => $validated['razorpay_order_id'] ?? null,
                'play_purchase_token' => $validated['play_purchase_token'] ?? null,
            ]);
        });

        return response()->json([
            'ok' => true,
            'stub' => true,
            'subscription' => $subscription,
            'plan' => $subscription->plan,
        ]);
    }
}
