<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\OtpCode;
use App\Models\PrinterReport;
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
            'quota_balance' => $user->quotaBalance(),
        ]);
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
