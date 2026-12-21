<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\ReferralService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

class ReferralController extends Controller
{
    public function __construct(private readonly ReferralService $referralService) {}

    public function apply(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'min:4', 'max:16'],
        ]);

        try {
            $referral = $this->referralService->applyCode($request->user(), $validated['code']);
        } catch (InvalidArgumentException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'error' => 'referral_invalid',
            ], 422);
        }

        return response()->json([
            'ok' => true,
            'referral' => $referral,
            'message' => 'Referral code applied. Rewards unlock after your first print.',
        ], 201);
    }

    public function stats(Request $request): JsonResponse
    {
        return response()->json($this->referralService->statsFor($request->user()));
    }
}
