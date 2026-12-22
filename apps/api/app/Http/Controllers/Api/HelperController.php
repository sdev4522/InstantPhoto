<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\HelperPairing;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class HelperController extends Controller
{
    public function pair(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'pairing_code' => ['required', 'string', 'min:4', 'max:64'],
            'helper_id' => ['nullable', 'string', 'max:128'],
            'printer_profile' => ['nullable', 'array'],
        ]);

        $user = $request->user();
        $helperId = $validated['helper_id'] ?? $validated['pairing_code'];
        $plainToken = Str::random(48);

        $pairing = HelperPairing::query()->updateOrCreate(
            ['user_id' => $user->id, 'helper_id' => $helperId],
            [
                'pairing_token_hash' => Hash::make($plainToken),
                'printer_profile' => $validated['printer_profile'] ?? null,
                'last_seen_at' => now(),
            ],
        );

        return response()->json([
            'helper_id' => $pairing->helper_id,
            'token' => $plainToken,
            'printer_profile' => $pairing->printer_profile,
            'paired_at' => $pairing->updated_at,
        ], 201);
    }
}
