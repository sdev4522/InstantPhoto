<?php

namespace Tests\Feature;

use App\Jobs\SendBroadcast;
use App\Models\Device;
use App\Models\Payment;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Billing\PlaySubscriptions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** SMS OTP, push broadcast and Google Play Billing against faked provider HTTP. */
class IntegrationsTest extends TestCase
{
    use RefreshDatabase;

    private array $gsub = [];

    /** Sanctum caches the resolved user per test; switch users like separate phones would. */
    private function as(User $u, string $name = 't'): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($u->createToken($name)->plainTextToken);
    }

    public function test_msg91_sends_otp_and_provider_failure_is_503_without_eating_the_limit(): void
    {
        config(['turantphoto.otp_driver' => 'msg91', 'services.msg91.key' => 'k', 'services.msg91.otp_template_id' => 'tpl']);
        Http::fake(['control.msg91.com/*' => Http::sequence()->push(['type' => 'success'])->push(['type' => 'error', 'message' => 'bad'], 400)]);
        $this->postJson('/api/auth/send-otp', ['mobile' => '9876501234'])->assertOk()->assertJsonMissingPath('debug_otp');
        Http::assertSent(fn ($r) => $r['mobile'] === '919876501234' && $r['template_id'] === 'tpl' && preg_match('/^\d{6}$/', (string) $r['otp']));
        $this->postJson('/api/auth/send-otp', ['mobile' => '9876501235'])->assertStatus(503);
        $this->assertDatabaseMissing('otp_codes', ['mobile' => '9876501235']);
    }

    public function test_fast2sms_driver(): void
    {
        config(['turantphoto.otp_driver' => 'fast2sms', 'services.fast2sms.key' => 'k']);
        Http::fake(['www.fast2sms.com/*' => Http::response(['return' => true])]);
        $this->postJson('/api/auth/send-otp', ['mobile' => '9876501236'])->assertOk();
        Http::assertSent(fn ($r) => $r['route'] === 'otp' && $r['numbers'] === '9876501236');
    }

    public function test_push_token_and_broadcast_audience(): void
    {
        $free = User::factory()->create();
        $paid = User::factory()->create();
        Subscription::query()->create(['user_id' => $paid->id, 'plan' => 'pro', 'status' => 'active', 'ends_at' => now()->addDays(5)]);
        $this->as($free, 't')->postJson('/api/me/push-token', ['device_id' => 'd1', 'token' => 'ExponentPushToken[free1]'])->assertOk();
        $this->as($paid, 't')->postJson('/api/me/push-token', ['device_id' => 'd2', 'token' => 'ExponentPushToken[paid1]'])->assertOk();
        $this->as($free, 't2')->postJson('/api/me/push-token', ['device_id' => 'd1', 'token' => 'not-a-token'])->assertStatus(422);

        Http::fake(['exp.host/*' => Http::response(['data' => [['status' => 'error', 'details' => ['error' => 'DeviceNotRegistered']]]])]);
        (new SendBroadcast('Hi', 'Naya feature', 'paid'))->handle();
        Http::assertSent(fn ($r) => count($r->data()) === 1 && $r->data()[0]['to'] === 'ExponentPushToken[paid1]');
        $this->assertNull(Device::query()->where('device_id', 'd2')->value('fcm_token')); // dead token cleaned
        $this->assertNotNull(Device::query()->where('device_id', 'd1')->value('fcm_token'));
    }

    private function fakeGoogle(array $sub): void
    {
        $this->gsub = $sub;
        if (config('turantphoto.payment_driver') === 'play') {
            return; // fakes already registered; the closure reads $this->gsub
        }
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        openssl_pkey_export($key, $pem);
        config(['turantphoto.payment_driver' => 'play', 'services.google_play.service_account_json' => json_encode(['client_email' => 'svc@x.iam.gserviceaccount.com', 'private_key' => $pem, 'token_uri' => 'https://oauth2.googleapis.com/token']),
            'services.google_play.products' => ['basic' => 'turant_basic_monthly', 'pro' => 'turant_pro_monthly'], 'services.google_play.rtdn_secret' => 's3cret']);
        Http::fake([
            'oauth2.googleapis.com/*' => Http::response(['access_token' => 'ya29.test', 'expires_in' => 3600]),
            'androidpublisher.googleapis.com/*:acknowledge' => Http::response([], 200),
            'androidpublisher.googleapis.com/*' => fn () => Http::response($this->gsub),
        ]);
    }

    private function playSub(User $u, string $state = 'SUBSCRIPTION_STATE_ACTIVE', string $order = 'GPA.1'): array
    {
        return ['subscriptionState' => $state, 'latestOrderId' => $order, 'acknowledgementState' => 'ACKNOWLEDGEMENT_STATE_PENDING', 'startTime' => now()->toIso8601String(),
            'externalAccountIdentifiers' => ['obfuscatedExternalAccountId' => PlaySubscriptions::accountId($u)],
            'lineItems' => [['productId' => 'turant_pro_monthly', 'expiryTime' => now()->addMonth()->toIso8601String()]]];
    }

    public function test_play_purchase_verified_with_google_grants_plan_once(): void
    {
        $u = User::factory()->create();
        $this->fakeGoogle($this->playSub($u));
        $body = ['method' => 'play_store', 'plan' => 'pro', 'purchase_token' => 'tok-1', 'product_id' => 'turant_pro_monthly'];
        $this->as($u)->postJson('/api/subscription/verify', $body)->assertOk()->assertJsonPath('plan', 'pro');
        $this->as($u)->postJson('/api/subscription/verify', $body)->assertOk(); // restore / retry
        $this->assertSame('pro', $u->fresh()->currentPlan());
        $this->assertSame(1, Payment::query()->where('gateway_payment_id', 'GPA.1')->count());
        Http::assertSent(fn ($r) => str_contains($r->url(), ':acknowledge'));
        $this->as($u)->getJson('/api/me')->assertJsonPath('billing_account_id', PlaySubscriptions::accountId($u));
    }

    public function test_play_token_cannot_be_reused_or_faked(): void
    {
        $owner = User::factory()->create();
        $thief = User::factory()->create();
        $this->fakeGoogle($this->playSub($owner));
        $body = ['method' => 'play_store', 'plan' => 'pro', 'purchase_token' => 'tok-2', 'product_id' => 'turant_pro_monthly'];
        $this->as($thief, 't')->postJson('/api/subscription/verify', $body)->assertStatus(422)->assertJsonPath('error', 'account_mismatch');
        $this->as($owner, 't')->postJson('/api/subscription/verify', $body)->assertOk();
        $this->as($thief, 't2')->postJson('/api/subscription/verify', $body)->assertStatus(422)->assertJsonPath('error', 'token_belongs_to_other_account');
        $this->as($owner, 't3')->postJson('/api/subscription/verify', [...$body, 'product_id' => 'turant_basic_monthly'])->assertStatus(422);
        $this->assertSame('free', $thief->fresh()->currentPlan());
    }

    public function test_rtdn_webhook_updates_expiry_and_records_renewal(): void
    {
        $u = User::factory()->create();
        $this->fakeGoogle($this->playSub($u));
        $this->as($u, 't')->postJson('/api/subscription/verify', ['method' => 'play_store', 'plan' => 'pro', 'purchase_token' => 'tok-3', 'product_id' => 'turant_pro_monthly'])->assertOk();

        $this->fakeGoogle($this->playSub($u, 'SUBSCRIPTION_STATE_EXPIRED', 'GPA.1..0'));
        $msg = ['message' => ['data' => base64_encode(json_encode(['subscriptionNotification' => ['purchaseToken' => 'tok-3', 'notificationType' => 13]]))]];
        $this->postJson('/api/webhooks/google-play?secret=wrong', $msg)->assertForbidden();
        $this->postJson('/api/webhooks/google-play?secret=s3cret', $msg)->assertNoContent();
        $this->assertSame('free', $u->fresh()->currentPlan());
        $this->assertSame(2, Payment::query()->where('user_id', $u->id)->count());
    }
}
