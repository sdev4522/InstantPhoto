<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'msg91' => ['key' => env('MSG91_AUTH_KEY'), 'otp_template_id' => env('MSG91_OTP_TEMPLATE_ID')],
    'fast2sms' => ['key' => env('FAST2SMS_API_KEY')],
    'expo_push' => ['access_token' => env('EXPO_PUSH_ACCESS_TOKEN')],
    'google_play' => [
        'package' => env('GOOGLE_PLAY_PACKAGE', 'in.turantphoto.app'),
        // Service account JSON (Play Console → API access → "View financial data" + "Manage orders").
        'service_account_json' => env('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'),
        'rtdn_secret' => env('GOOGLE_PLAY_RTDN_SECRET'),
        'products' => ['basic' => env('GOOGLE_PLAY_SKU_BASIC', 'turant_basic_monthly'), 'pro' => env('GOOGLE_PLAY_SKU_PRO', 'turant_pro_monthly')],
    ],

];
