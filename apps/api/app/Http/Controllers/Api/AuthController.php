<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\User;
use App\Services\OtpService;
use App\Services\QuotaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

class AuthController extends Controller
{
    public function __construct(
        private readonly OtpService $otpService,
        private readonly QuotaService $quotaService,
    ) {}

    public function sendOtp(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'mobile' => ['required', 'string', 'min:10', 'max:15'],
        ]);

        $mobile = $this->otpService->normalizeMobile($validated['mobile']);
        if (! preg_match('/^[6-9]\d{9}$/', $mobile)) {
            return response()->json([
                'message' => 'Please enter a valid 10-digit Indian mobile number.',
                'errors' => ['mobile' => ['Invalid mobile number format.']],
            ], 422);
        }

        try {
            $payload = $this->otpService->send($mobile);
        } catch (\LogicException $e) {
            report($e);

            return response()->json(['message' => 'OTP service unavailable. Please try again later.', 'error' => 'otp_unavailable'], 503);
        } catch (RuntimeException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'error' => 'otp_rate_limited',
            ], 429);
        }

        return response()->json($payload);
    }

    public function verifyOtp(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'mobile' => ['required', 'string', 'min:10', 'max:15'],
            'otp' => ['required', 'string', 'digits:6'],
            'device_id' => ['nullable', 'string', 'max:128'],
            'platform' => ['nullable', 'in:android,ios'],
            'app_version' => ['nullable', 'string', 'max:32'],
            'fcm_token' => ['nullable', 'string', 'max:255'],
        ]);

        $mobile = $this->otpService->normalizeMobile($validated['mobile']);

        if (! $this->otpService->verify($mobile, $validated['otp'])) {
            return response()->json([
                'message' => 'Invalid or expired OTP.',
                'error' => 'invalid_otp',
            ], 422);
        }

        $user = User::query()->where('mobile', $mobile)->first();
        $isNewUser = $user === null;

        if ($isNewUser) {
            $user = User::query()->create([
                'mobile' => $mobile,
                'language' => 'hi',
                'status' => 'active',
            ]);
        }

        if ($user->isBlocked()) {
            return response()->json([
                'message' => 'Your account has been blocked. Please contact support.',
                'error' => 'account_blocked',
            ], 403);
        }

        $deviceId = $validated['device_id'] ?? null;
        if ($deviceId !== null && $deviceId !== '') {
            Device::query()->updateOrCreate(
                ['user_id' => $user->id, 'device_id' => $deviceId],
                [
                    'platform' => $validated['platform'] ?? 'android',
                    'app_version' => $validated['app_version'] ?? null,
                    'fcm_token' => $validated['fcm_token'] ?? null,
                ],
            );
        }

        if ($isNewUser) {
            $this->quotaService->grantInitialFreeQuota($user, $deviceId);
        }

        $token = $user->createToken($deviceId ?: 'mobile-app')->plainTextToken;

        return response()->json([
            'token' => $token,
            'is_new_user' => $isNewUser,
            'user' => $user->fresh(),
            'plan' => $user->currentPlan(),
            'quota_balance' => $user->quotaBalance(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()?->currentAccessToken()?->delete();

        return response()->json(['ok' => true]);
    }
}
