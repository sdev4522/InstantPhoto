<?php

namespace Database\Seeders;

use App\Models\AdminUser;
use App\Models\AppConfig;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $defaults = [
            'free_sheets' => ['value' => 20, 'description' => 'Free sheets granted to new users (once per device)'],
            'price_basic' => ['value' => 99, 'description' => 'Monthly Basic plan price in INR'],
            'price_pro' => ['value' => 199, 'description' => 'Monthly Pro plan price in INR'],
            'referral_reward_sheets' => ['value' => 20, 'description' => 'Bonus sheets awarded to both referrer and referee'],
            'referral_monthly_cap' => ['value' => 5, 'description' => 'Max rewarded referrals per referrer per month'],
            'quota_grace_sheets' => ['value' => 5, 'description' => 'Offline negative balance grace before blocking prints'],
            'min_app_version' => ['value' => '1.0.0', 'description' => 'Minimum supported mobile app version'],
            'feature_flags' => [
                'value' => [
                    'ai_bg_removal' => true,
                    'wifi_direct_print' => true,
                    'referral_enabled' => true,
                    'razorpay_enabled' => false,
                    'play_billing_enabled' => true,
                    'form_presets' => false,
                ],
                'description' => 'Remote feature flags sent via /api/config',
            ],
        ];

        foreach ($defaults as $key => $meta) {
            AppConfig::query()->firstOrCreate(
                ['key' => $key],
                ['value' => $meta['value'], 'description' => $meta['description']],
            );
        }

        AdminUser::query()->firstOrCreate(
            ['email' => env('ADMIN_DEFAULT_EMAIL', 'admin@turantphoto.in')],
            [
                'name' => 'Super Admin',
                'password' => env('ADMIN_DEFAULT_PASSWORD', 'ChangeMe@123'),
                'role' => 'super_admin',
            ],
        );
    }
}
