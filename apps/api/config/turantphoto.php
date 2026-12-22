<?php

return [
    /*
    |--------------------------------------------------------------------------
    | OTP Configuration
    |--------------------------------------------------------------------------
    | Supported drivers: "log" (stub for local/dev/MVP before SMS gateway).
    */
    'otp_driver' => env('TURANTPHOTO_OTP_DRIVER', 'log'),
    'otp_ttl_seconds' => (int) env('TURANTPHOTO_OTP_TTL', 300),
    'otp_rate_limit_per_hour' => (int) env('TURANTPHOTO_OTP_RATE_LIMIT', 3),
    'otp_max_attempts' => (int) env('TURANTPHOTO_OTP_MAX_ATTEMPTS', 5),
    'expose_debug_otp' => (bool) env('TURANTPHOTO_EXPOSE_DEBUG_OTP', false),

    /*
    |--------------------------------------------------------------------------
    | Payment Configuration
    |--------------------------------------------------------------------------
    | Phase 4 will wire Razorpay and Google Play Billing. Keep "stub" for dev
    | or "unconfigured" to return 501 on live verification calls.
    */
    'review_mobile' => env('TURANTPHOTO_REVIEW_MOBILE'),
    'review_otp' => env('TURANTPHOTO_REVIEW_OTP'),
    'support_email' => env('TURANTPHOTO_SUPPORT_EMAIL'),
    'support_whatsapp' => env('TURANTPHOTO_SUPPORT_WHATSAPP'),

    'payment_driver' => env('TURANTPHOTO_PAYMENT_DRIVER', env('APP_ENV') === 'production' ? 'unconfigured' : 'stub'),

    /*
    |--------------------------------------------------------------------------
    | Default Config Fallbacks (used when app_config table has no row)
    |--------------------------------------------------------------------------
    */
    'defaults' => [
        'free_sheets' => 20,
        'price_basic' => 99,
        'price_pro' => 199,
        'referral_reward_sheets' => 20,
        'referral_monthly_cap' => 5,
        'quota_grace_sheets' => 5,
        'min_app_version' => '1.0.0',
        'feature_flags' => [
            'ai_bg_removal' => true,
            'wifi_direct_print' => true,
            'referral_enabled' => true,
            'razorpay_enabled' => false,
            'play_billing_enabled' => true,
            'form_presets' => false,
        ],
        // Print routes (Wi-Fi IPP direct / PC Helper). ipp_blocked_models forces the Helper route for
        // models that failed the real-shop test (decide from data, not guesses).
        'printer' => [
            'ipp_enabled' => true,
            'ipp_blocked_models' => [],
            'helper_protocol' => 1,
            'helper_min_version' => '0.1.0',
            'helper_download_url' => '',
        ],
        'free_reprint_minutes' => 10,
    ],
];
