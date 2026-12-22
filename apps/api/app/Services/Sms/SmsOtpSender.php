<?php

namespace App\Services\Sms;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Sends the login OTP by SMS. Drivers: msg91 (OTP API v5, DLT template), fast2sms (route "otp").
 * Indian SMS needs a DLT-registered sender + template: register before going live.
 */
class SmsOtpSender
{
    public function send(string $mobile10, string $otp): void
    {
        $driver = config('turantphoto.otp_driver');
        $res = match ($driver) {
            'msg91' => Http::timeout(8)->withHeaders(['authkey' => (string) config('services.msg91.key')])
                ->post('https://control.msg91.com/api/v5/otp', [
                    'template_id' => config('services.msg91.otp_template_id'),
                    'mobile' => '91'.$mobile10,
                    'otp' => $otp,
                    'otp_expiry' => (int) ceil(config('turantphoto.otp_ttl_seconds', 300) / 60),
                ]),
            'fast2sms' => Http::timeout(8)->asForm()->withHeaders(['authorization' => (string) config('services.fast2sms.key')])
                ->post('https://www.fast2sms.com/dev/bulkV2', ['route' => 'otp', 'variables_values' => $otp, 'numbers' => $mobile10, 'flash' => 0]),
            default => throw new \LogicException("Unknown OTP driver [{$driver}]"),
        };

        $ok = $res->successful() && ($driver !== 'fast2sms' || $res->json('return') === true) && ($driver !== 'msg91' || $res->json('type') !== 'error');
        if (! $ok) {
            // Never log the OTP; the provider body is enough to debug.
            report(new RuntimeException("SMS OTP via {$driver} failed: HTTP {$res->status()} ".mb_substr($res->body(), 0, 300)));
            throw new \LogicException('SMS provider error');
        }
    }
}
