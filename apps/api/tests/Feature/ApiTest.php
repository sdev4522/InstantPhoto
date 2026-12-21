<?php

namespace Tests\Feature;

use App\Models\AppConfig;
use App\Models\HelperPairing;
use App\Models\OtpCode;
use App\Models\Referral;
use App\Models\Subscription;
use App\Models\User;
use App\Services\QuotaService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class ApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
    }

    private function issueAndGetOtp(string $mobile): string
    {
        $capturedOtp = null;
        Log::shouldReceive('info')
            ->once()
            ->withArgs(function (string $message, array $context) use (&$capturedOtp): bool {
                if (str_contains($message, 'OTP STUB') && isset($context['otp'])) {
                    $capturedOtp = $context['otp'];

                    return true;
                }

                return false;
            });

        $this->postJson('/api/auth/send-otp', ['mobile' => $mobile])
            ->assertOk()
            ->assertJson(['ok' => true]);

        $this->assertNotNull($capturedOtp);

        return $capturedOtp;
    }

    public function test_config_and_plans_match_mobile_contract(): void
    {
        $this->getJson('/api/config')
            ->assertOk()
            ->assertJsonStructure([
                'free_sheets',
                'prices' => ['basic', 'pro'],
                'min_app_version',
                'flags',
            ])
            ->assertJsonPath('free_sheets', 20)
            ->assertJsonPath('prices.basic', 99)
            ->assertJsonPath('prices.pro', 199);

        AppConfig::query()->where('key', 'price_basic')->update(['value' => 119]);

        $this->getJson('/api/config')->assertJsonPath('prices.basic', 119);
        $this->getJson('/api/plans')
            ->assertOk()
            ->assertJsonPath('plans.1.price_inr', 119);
    }

    public function test_otp_flow_rate_limiting_and_me_contract(): void
    {
        $otp = $this->issueAndGetOtp('+91 9876543210');

        // Wrong OTP rejected
        $this->postJson('/api/auth/verify-otp', [
            'mobile' => '9876543210',
            'otp' => '000000',
        ])->assertStatus(422);

        // Correct OTP logs in, creates user, grants 20 free sheets
        $verify = $this->postJson('/api/auth/verify-otp', [
            'mobile' => '9876543210',
            'otp' => $otp,
            'device_id' => 'device-abc-1',
            'platform' => 'android',
        ])->assertOk()
            ->assertJsonPath('plan', 'free')
            ->assertJsonPath('quota_balance', 20)
            ->assertJsonPath('is_new_user', true);

        $token = $verify->json('token');
        $this->assertNotEmpty($token);

        $this->withToken($token)
            ->getJson('/api/me')
            ->assertOk()
            ->assertJsonStructure([
                'user' => ['id', 'mobile', 'referral_code'],
                'plan',
                'quota_balance',
            ])
            ->assertJsonPath('user.mobile', '9876543210')
            ->assertJsonPath('plan', 'free')
            ->assertJsonPath('quota_balance', 20);

        // Update profile
        $this->withToken($token)
            ->patchJson('/api/me', [
                'name' => 'Ramesh Kumar',
                'shop_name' => 'Ramesh CSC',
                'city' => 'Lucknow',
                'language' => 'hi',
            ])
            ->assertOk()
            ->assertJsonPath('user.shop_name', 'Ramesh CSC');

        // Rate limit: 2 more allowed in the same hour (total 3), 4th returns 429
        OtpCode::query()->create(['mobile' => '9876543210', 'code_hash' => Hash::make('111111'), 'expires_at' => now()->addMinutes(5)]);
        OtpCode::query()->create(['mobile' => '9876543210', 'code_hash' => Hash::make('222222'), 'expires_at' => now()->addMinutes(5)]);

        $this->postJson('/api/auth/send-otp', ['mobile' => '9876543210'])
            ->assertStatus(429)
            ->assertJsonPath('error', 'otp_rate_limited');
    }

    public function test_second_account_on_same_device_does_not_get_free_quota(): void
    {
        $otp1 = $this->issueAndGetOtp('9876500001');
        $this->postJson('/api/auth/verify-otp', [
            'mobile' => '9876500001',
            'otp' => $otp1,
            'device_id' => 'shared-device-99',
        ])->assertOk()->assertJsonPath('quota_balance', 20);

        $otp2 = $this->issueAndGetOtp('9876500002');
        $this->postJson('/api/auth/verify-otp', [
            'mobile' => '9876500002',
            'otp' => $otp2,
            'device_id' => 'shared-device-99',
        ])->assertOk()->assertJsonPath('quota_balance', 0);
    }

    public function test_prints_and_offline_sync_match_mobile_contract(): void
    {
        $user = User::factory()->create(['mobile' => '9876511111']);
        app(QuotaService::class)->grantInitialFreeQuota($user);
        $token = $user->createToken('test')->plainTextToken;

        // Single print of 32 photos on 1 sheet debits 1
        $this->withToken($token)
            ->postJson('/api/prints', [
                'count' => 32,
                'sheets' => 1,
                'paper' => 'a4',
                'preset' => 'passport_35x45',
                'status' => 'done',
            ])
            ->assertCreated()
            ->assertJsonPath('quota_balance', 19);

        // Mobile offline batch sync using client_id + sheets + printed_at
        $syncPayload = [
            'jobs' => [
                [
                    'client_id' => 'local-job-1',
                    'count' => 16,
                    'sheets' => 2,
                    'paper' => '4x6',
                    'preset' => 'passport_35x45',
                    'status' => 'done',
                    'printed_at' => now()->toIso8601String(),
                ],
                [
                    'client_id' => 'local-job-2',
                    'count' => 8,
                    'sheets' => 1,
                    'paper' => '4x6',
                    'preset' => 'passport_35x45',
                    'status' => 'failed',
                    'printed_at' => now()->toIso8601String(),
                ],
            ],
        ];

        $this->withToken($token)
            ->postJson('/api/prints/sync', $syncPayload)
            ->assertOk()
            ->assertJsonPath('synced', 2)
            ->assertJsonPath('skipped', 0)
            ->assertJsonPath('quota_balance', 17); // 19 - 2 (failed job does not debit)

        // Idempotent retry skips duplicates without double debiting
        $this->withToken($token)
            ->postJson('/api/prints/sync', $syncPayload)
            ->assertOk()
            ->assertJsonPath('synced', 0)
            ->assertJsonPath('skipped', 2)
            ->assertJsonPath('quota_balance', 17);

        // Paid plan prints without debiting quota
        Subscription::query()->create([
            'user_id' => $user->id,
            'plan' => 'basic',
            'status' => 'active',
            'starts_at' => now(),
            'ends_at' => now()->addMonth(),
        ]);

        $this->withToken($token)
            ->postJson('/api/prints', [
                'count' => 8,
                'sheets' => 3,
                'paper' => '4x6',
            ])
            ->assertCreated()
            ->assertJsonPath('quota_balance', 17);
    }

    public function test_quota_grace_limit_blocks_free_user_after_minus_five(): void
    {
        $user = User::factory()->create();
        app(QuotaService::class)->adjust($user, 'admin_adjustment', -5, 'test');
        $token = $user->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->postJson('/api/prints', ['count' => 8, 'paper' => '4x6'])
            ->assertStatus(402)
            ->assertJsonPath('error', 'quota_exceeded')
            ->assertJsonPath('quota_balance', -5);
    }

    public function test_referral_apply_first_print_reward_and_monthly_cap(): void
    {
        $referrer = User::factory()->create();
        $referee = User::factory()->create();
        $quota = app(QuotaService::class);
        $quota->grantInitialFreeQuota($referrer);
        $quota->grantInitialFreeQuota($referee);

        $refereeToken = $referee->createToken('test')->plainTextToken;
        $referrerToken = $referrer->createToken('test')->plainTextToken;

        // Self-referral rejected
        $this->withToken($referrerToken)
            ->postJson('/api/referral/apply', ['code' => $referrer->referral_code])
            ->assertStatus(422);

        $this->app['auth']->forgetGuards();

        // Valid referral apply
        $this->withToken($refereeToken)
            ->postJson('/api/referral/apply', ['code' => $referrer->referral_code])
            ->assertCreated()
            ->assertJsonPath('ok', true);

        // Duplicate apply rejected
        $this->withToken($refereeToken)
            ->postJson('/api/referral/apply', ['code' => $referrer->referral_code])
            ->assertStatus(422);

        // First print rewards both sides +20 sheets
        $this->withToken($refereeToken)
            ->postJson('/api/prints', ['count' => 8, 'paper' => '4x6', 'status' => 'done'])
            ->assertCreated()
            ->assertJsonPath('quota_balance', 39); // 20 - 1 + 20

        $this->assertSame(40, $referrer->quotaBalance()); // 20 + 20

        $this->app['auth']->forgetGuards();

        $this->withToken($referrerToken)
            ->getJson('/api/referral/stats')
            ->assertOk()
            ->assertJsonPath('invited', 1)
            ->assertJsonPath('rewarded', 1)
            ->assertJsonPath('earned_sheets', 20);

        // Enforce monthly cap of 5
        for ($i = 0; $i < 4; $i++) {
            $other = User::factory()->create();
            Referral::query()->create([
                'referrer_id' => $referrer->id,
                'referee_id' => $other->id,
                'status' => 'rewarded',
                'rewarded_at' => now(),
            ]);
        }

        $this->app['auth']->forgetGuards();

        $sixth = User::factory()->create();
        $sixthToken = $sixth->createToken('test')->plainTextToken;
        $this->withToken($sixthToken)
            ->postJson('/api/referral/apply', ['code' => $referrer->referral_code])
            ->assertCreated();
        $this->withToken($sixthToken)
            ->postJson('/api/prints', ['count' => 4, 'paper' => '4x6', 'status' => 'done'])
            ->assertCreated();

        $this->assertSame(40, $referrer->quotaBalance()); // capped at 5 rewards
        $this->assertDatabaseHas('referrals', [
            'referee_id' => $sixth->id,
            'status' => 'first_print',
        ]);
    }

    public function test_helper_pair_subscription_stub_and_support_ticket(): void
    {
        $user = User::factory()->create();
        $token = $user->createToken('test')->plainTextToken;

        $pair = $this->withToken($token)
            ->postJson('/api/helper/pair', [
                'pairing_code' => 'PAIR-1234',
                'printer_profile' => ['name' => 'Epson L805', 'paper' => '4x6'],
            ])
            ->assertCreated()
            ->assertJsonStructure(['helper_id', 'token', 'paired_at']);

        $plainHelperToken = $pair->json('token');
        $stored = HelperPairing::query()->where('user_id', $user->id)->firstOrFail();
        $this->assertNotSame($plainHelperToken, $stored->pairing_token_hash);
        $this->assertTrue(Hash::check($plainHelperToken, $stored->pairing_token_hash));

        // Subscription stub flow
        $create = $this->withToken($token)
            ->postJson('/api/subscription/create', ['plan' => 'pro', 'method' => 'razorpay'])
            ->assertCreated()
            ->assertJsonPath('amount', 199);

        $this->withToken($token)
            ->postJson('/api/subscription/verify', [
                'plan' => 'pro',
                'payment_id' => $create->json('payment_id'),
                'method' => 'razorpay',
            ])
            ->assertOk()
            ->assertJsonPath('plan', 'pro');

        $this->withToken($token)->getJson('/api/me')->assertJsonPath('plan', 'pro');

        // Unconfigured payment driver returns 501
        config(['turantphoto.payment_driver' => 'razorpay']);
        $this->withToken($token)
            ->postJson('/api/subscription/verify', ['plan' => 'basic'])
            ->assertStatus(501);

        // Support ticket
        $this->withToken($token)
            ->postJson('/api/support', ['message' => 'Printer Epson L805 margin issue'])
            ->assertCreated()
            ->assertJsonPath('ok', true);
    }
}
