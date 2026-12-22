<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\OtpCode;
use App\Models\PrinterReport;
use App\Services\Billing\PlaySubscriptions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class ProfileController extends Controller
{
    public function me(Request $request): JsonResponse
    {
        $user = $request->user();
        $user->load('activeSubscription');

        return response()->json([
            'user' => $user,
            'plan' => $user->currentPlan(),
            'plan_ends_at' => $user->activeSubscription?->ends_at?->toIso8601String(),
            'quota_balance' => $user->quotaBalance(),
            // Opaque id passed to Google Play at purchase, checked again on the server (anti token-sharing).
            'billing_account_id' => PlaySubscriptions::accountId($user),
        ]);
    }

    /** Expo push token for this phone (Console → Broadcast). Token null = notifications turned off. */
    public function pushToken(Request $request): JsonResponse
    {
        $v = $request->validate([
            'device_id' => ['required', 'string', 'max:128'],
            'token' => ['nullable', 'string', 'max:255', 'regex:/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/'],
            'platform' => ['nullable', 'in:android,ios'],
            'app_version' => ['nullable', 'string', 'max:32'],
        ]);
        if ($v['token']) {
            // A token belongs to one phone: if another account had it (shop changed number), detach it there.
            Device::query()->where('fcm_token', $v['token'])->where('user_id', '!=', $request->user()->id)->update(['fcm_token' => null]);
        }
        Device::query()->updateOrCreate(
            ['user_id' => $request->user()->id, 'device_id' => $v['device_id']],
            array_filter(['fcm_token' => $v['token'], 'platform' => $v['platform'] ?? null, 'app_version' => $v['app_version'] ?? null], fn ($x) => $x !== null) + ['fcm_token' => null],
        );

        return response()->json(['ok' => true]);
    }

    /**
     * Account deletion (Google Play + App Store requirement). Personal data is erased now; payment and
     * subscription rows are kept (detached from any name/number) for GST/accounting. Device ids are kept
     * so a deleted-and-recreated account does not get the free sheets again.
     */
    public function destroy(Request $request): JsonResponse
    {
        $user = $request->user();

        DB::transaction(function () use ($user): void {
            $user->tokens()->delete();
            $user->printJobs()->delete();
            $user->supportTickets()->delete();
            $user->helperPairings()->delete();
            PrinterReport::query()->where('user_id', $user->id)->delete();
            OtpCode::query()->where('mobile', $user->mobile)->delete();
            $user->devices()->update(['fcm_token' => null]);
            $user->subscriptions()->where('status', 'active')->update(['status' => 'cancelled', 'ends_at' => now()]);
            $user->forceFill([
                'mobile' => 'del'.$user->id,
                'name' => null,
                'shop_name' => null,
                'email' => null,
                'city' => null,
                'state' => null,
                'status' => 'deleted',
                'remember_token' => null,
            ])->save();
        });
        Log::info('account.deleted', ['user_id' => $user->id]);

        return response()->json(['ok' => true]);
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['nullable', 'string', 'max:120'],
            'shop_name' => ['nullable', 'string', 'max:160'],
            'email' => ['nullable', 'email', 'max:160'],
            'city' => ['nullable', 'string', 'max:100'],
            'state' => ['nullable', 'string', 'max:100'],
            'language' => ['nullable', 'in:hi,en'],
        ]);

        $user = $request->user();
        $user->update($validated);

        return response()->json([
            'user' => $user->fresh(),
            'plan' => $user->currentPlan(),
            'quota_balance' => $user->quotaBalance(),
        ]);
    }
}
