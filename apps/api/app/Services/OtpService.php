<?php

namespace App\Services;

use App\Models\OtpCode;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class OtpService
{
    public function normalizeMobile(string $mobile): string
    {
        $digits = preg_replace('/\D+/', '', $mobile) ?? '';

        if (strlen($digits) === 12 && str_starts_with($digits, '91')) {
            $digits = substr($digits, 2);
        } elseif (strlen($digits) === 11 && str_starts_with($digits, '0')) {
            $digits = substr($digits, 1);
        }

        return $digits;
    }

    public function send(string $mobile): array
    {
        $normalized = $this->normalizeMobile($mobile);

        $recentCount = OtpCode::query()
            ->where('mobile', $normalized)
            ->where('created_at', '>=', now()->subHour())
            ->count();

        $limit = (int) config('turantphoto.otp_rate_limit_per_hour', 3);
        if ($recentCount >= $limit) {
            throw new RuntimeException('OTP rate limit exceeded. Please try again in an hour.');
        }

        $ttl = (int) config('turantphoto.otp_ttl_seconds', 300);
        $otp = (string) random_int(100000, 999999);

        OtpCode::query()->create([
            'mobile' => $normalized,
            'code_hash' => Hash::make($otp),
            'expires_at' => now()->addSeconds($ttl),
        ]);

        // Log stub driver (replace with MSG91 / Fast2SMS / Twilio adapter in production)
        Log::info('[OTP STUB] Verification code generated', [
            'driver' => config('turantphoto.otp_driver', 'log'),
            'mobile' => $normalized,
            'otp' => $otp,
            'expires_in' => $ttl,
        ]);

        $response = [
            'ok' => true,
            'mobile' => $normalized,
            'expires_in' => $ttl,
            'message' => 'OTP sent successfully.',
        ];

        if (app()->environment('local') && config('turantphoto.expose_debug_otp', false)) {
            $response['debug_otp'] = $otp;
        }

        return $response;
    }

    public function verify(string $mobile, string $otp): bool
    {
        $normalized = $this->normalizeMobile($mobile);
        $maxAttempts = (int) config('turantphoto.otp_max_attempts', 5);

        $record = OtpCode::query()
            ->where('mobile', $normalized)
            ->whereNull('consumed_at')
            ->latest('id')
            ->first();

        if ($record === null || $record->isExpired()) {
            return false;
        }

        if ($record->attempts >= $maxAttempts) {
            return false;
        }

        $record->increment('attempts');

        if (! Hash::check($otp, $record->code_hash)) {
            return false;
        }

        $record->update(['consumed_at' => now()]);

        return true;
    }
}
