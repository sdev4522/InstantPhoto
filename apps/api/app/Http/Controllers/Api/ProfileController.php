<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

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

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['nullable', 'string', 'max:120'],
            'shop_name' => ['nullable', 'string', 'max:160'],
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
