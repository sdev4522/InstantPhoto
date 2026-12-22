<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppConfig;
use Illuminate\Http\JsonResponse;

class ConfigController extends Controller
{
    public function config(): JsonResponse
    {
        return response()->json(AppConfig::publicPayload());
    }

    public function plans(): JsonResponse
    {
        $public = AppConfig::publicPayload();

        return response()->json([
            'currency' => 'INR',
            'plans' => [
                [
                    'id' => 'free',
                    'name' => 'Free',
                    'price_inr' => 0,
                    'period' => 'once',
                    'sheets_limit' => $public['free_sheets'],
                    'features' => [
                        'No watermark',
                        'Camera face guide + auto-crop',
                        'On-device background removal',
                        'LAN silent print via helper',
                    ],
                ],
                [
                    'id' => 'basic',
                    'name' => 'Basic',
                    'price_inr' => $public['prices']['basic'],
                    'period' => 'month',
                    'sheets_limit' => null,
                    'features' => [
                        'Unlimited passport sheets',
                        'Saved printer profiles',
                        '1-tap reprint & history',
                    ],
                ],
                [
                    'id' => 'pro',
                    'name' => 'Pro',
                    'price_inr' => $public['prices']['pro'],
                    'period' => 'month',
                    'sheets_limit' => null,
                    'features' => [
                        'Everything in Basic',
                        'Form presets (SSC/UPSC/PAN KB)',
                        'PVC card layout & signature resize',
                        'Priority WhatsApp support',
                    ],
                ],
            ],
        ]);
    }
}
