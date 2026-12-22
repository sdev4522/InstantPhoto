<?php

namespace Tests\Feature;

use App\Models\Payment;
use App\Models\PrintJob;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class SecurityTest extends TestCase
{
    use RefreshDatabase;

    public function test_payment_stub_never_grants_a_plan_in_production(): void
    {
        $u = User::factory()->create();
        $this->app['env'] = 'production';
        config(['turantphoto.payment_driver' => 'stub']);
        $this->withToken($u->createToken('t')->plainTextToken)
            ->postJson('/api/subscription/verify', ['plan' => 'pro'])->assertStatus(501);
        $this->assertSame('free', $u->fresh()->currentPlan());
    }

    public function test_otp_log_driver_refuses_production_and_never_returns_code(): void
    {
        $this->app['env'] = 'production';
        config(['turantphoto.otp_driver' => 'log', 'turantphoto.expose_debug_otp' => true]);
        $this->postJson('/api/auth/send-otp', ['mobile' => '9876500000'])->assertStatus(503)->assertJsonMissingPath('debug_otp');
    }

    public function test_store_review_login_works_without_sms_even_in_production(): void
    {
        $this->app['env'] = 'production';
        config(['turantphoto.otp_driver' => 'log', 'turantphoto.review_mobile' => '9999900001', 'turantphoto.review_otp' => '246810']);
        $this->postJson('/api/auth/send-otp', ['mobile' => '9999900001'])->assertOk()->assertJsonMissingPath('debug_otp');
        $this->postJson('/api/auth/verify-otp', ['mobile' => '9999900001', 'otp' => '246810'])->assertOk()->assertJsonStructure(['token']);
    }

    public function test_otp_endpoints_are_ip_throttled(): void
    {
        RateLimiter::clear('otp-m:127.0.0.1');
        foreach (range(1, 5) as $i) {
            $this->postJson('/api/auth/send-otp', ['mobile' => '98765000'.str_pad((string) $i, 2, '0', STR_PAD_LEFT)])->assertOk();
        }
        $this->postJson('/api/auth/send-otp', ['mobile' => '9876500099'])->assertStatus(429);
    }

    public function test_blocked_user_token_stops_working_immediately(): void
    {
        $u = User::factory()->create();
        $token = $u->createToken('t')->plainTextToken;
        $this->withToken($token)->getJson('/api/me')->assertOk();
        $u->forceFill(['status' => 'blocked'])->save();
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/me')->assertStatus(403)->assertJsonPath('error', 'account_blocked');
    }

    public function test_account_deletion_erases_personal_data_and_keeps_invoices(): void
    {
        $u = User::factory()->create(['mobile' => '9876512345', 'name' => 'Ramesh', 'shop_name' => 'Ramesh CSC']);
        app(QuotaService::class)->grantInitialFreeQuota($u, 'dev-1');
        PrintJob::query()->create(['user_id' => $u->id, 'count' => 8, 'paper' => '4x6', 'status' => 'done']);
        Payment::query()->create(['user_id' => $u->id, 'amount' => 99, 'method' => 'play_store', 'status' => 'paid', 'invoice_no' => 'TP-1']);
        $token = $u->createToken('t')->plainTextToken;

        $this->withToken($token)->deleteJson('/api/me')->assertOk();
        $u->refresh();
        $this->assertSame(['deleted', null, null], [$u->status, $u->name, $u->shop_name]);
        $this->assertNotSame('9876512345', $u->mobile);
        $this->assertSame(0, PrintJob::query()->count());
        $this->assertSame(1, Payment::query()->count());
        $this->assertSame(0, $u->tokens()->count());
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/me')->assertUnauthorized();
    }

    public function test_legal_pages_and_security_headers(): void
    {
        $this->get('/privacy')->assertOk()->assertSee('Privacy policy')->assertHeader('X-Content-Type-Options', 'nosniff')->assertHeader('X-Frame-Options', 'DENY');
        $this->get('/delete-account')->assertOk()->assertSee('Delete account');
        $this->getJson('/api/config')->assertHeader('Cache-Control', 'no-store, private');
    }
}
