<?php

namespace Tests\Feature;

use App\Models\AdminUser;
use App\Models\PrintJob;
use App\Models\SupportTicket;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** End-to-end contract: what the app sends shows up in the Console, and Console replies reach the app. */
class WiringTest extends TestCase
{
    use RefreshDatabase;

    public function test_failed_and_unknown_prints_reach_console_and_bill_once_when_done(): void
    {
        $u = User::factory()->create();
        app(QuotaService::class)->grantInitialFreeQuota($u);
        $t = $u->createToken('t')->plainTextToken;
        $job = fn (string $status, ?string $error = null) => ['jobs' => [['client_id' => 'j1', 'count' => 8, 'sheets' => 1, 'paper' => '4x6', 'status' => $status, 'error' => $error, 'route' => 'ipp', 'kind' => 'new', 'printed_at' => now()->toIso8601String()]]];

        $this->withToken($t)->postJson('/api/prints/sync', $job('failed', 'PAPER_OUT'))->assertOk()->assertJsonPath('quota_balance', 20);
        $this->assertSame(['failed', 'PAPER_OUT'], [PrintJob::query()->value('status'), PrintJob::query()->value('error')]);
        $this->withToken($t)->postJson('/api/prints/sync', $job('done'))->assertOk()->assertJsonPath('quota_balance', 19);
        $this->withToken($t)->postJson('/api/prints/sync', $job('done'))->assertOk()->assertJsonPath('quota_balance', 19);

        $admin = AdminUser::query()->forceCreate(['name' => 'A', 'email' => 'a@t.in', 'password' => Hash::make('x'), 'role' => 'super_admin']);
        $this->withoutVite()->actingAs($admin, 'admin')->get('/console/prints?route=ipp')->assertInertia(fn (Assert $p) => $p->has('jobs.data', 1));
    }

    public function test_profile_email_is_saved_and_visible_in_console(): void
    {
        $u = User::factory()->create();
        $this->withToken($u->createToken('t')->plainTextToken)->patchJson('/api/me', ['name' => 'Ravi', 'email' => 'ravi@shop.in'])->assertOk()->assertJsonPath('user.email', 'ravi@shop.in');
        $this->withToken($u->createToken('t2')->plainTextToken)->patchJson('/api/me', ['email' => 'not-an-email'])->assertStatus(422);
        $admin = AdminUser::query()->forceCreate(['name' => 'A', 'email' => 'a@t.in', 'password' => Hash::make('x'), 'role' => 'support']);
        $this->withoutVite()->actingAs($admin, 'admin')->get("/console/users/{$u->id}")->assertInertia(fn (Assert $p) => $p->where('user.email', 'ravi@shop.in')->has('printers'));
    }

    public function test_console_support_reply_reaches_the_app(): void
    {
        $u = User::factory()->create();
        $t = $u->createToken('t')->plainTextToken;
        $this->withToken($t)->postJson('/api/support', ['message' => 'Printer nahi mil raha'])->assertCreated();
        $ticket = SupportTicket::query()->firstOrFail();
        $admin = AdminUser::query()->forceCreate(['name' => 'A', 'email' => 'a@t.in', 'password' => Hash::make('x'), 'role' => 'support']);
        $this->actingAs($admin, 'admin')->post("/console/support/{$ticket->id}", ['reply' => 'Helper restart karo', 'status' => 'resolved']);
        $this->withToken($t)->getJson('/api/support')->assertOk()->assertJsonPath('tickets.0.reply', 'Helper restart karo')->assertJsonPath('tickets.0.status', 'resolved');
    }

    public function test_console_config_reaches_app_config(): void
    {
        $admin = AdminUser::query()->forceCreate(['name' => 'A', 'email' => 'a@t.in', 'password' => Hash::make('x'), 'role' => 'super_admin']);
        $this->withoutVite()->actingAs($admin, 'admin');
        $cfg = $this->get('/console/config')->viewData('page')['props']['config'];
        $cfg['min_app_version'] = '1.2.0';
        $cfg['feature_flags']['referral_enabled'] = false;
        $cfg['printer']['helper_min_version'] = '0.2.0';
        $this->post('/console/config', $cfg)->assertSessionHas('ok');
        $this->getJson('/api/config')->assertJsonPath('min_app_version', '1.2.0')->assertJsonPath('flags.referral_enabled', false)->assertJsonPath('printer.helper_min_version', '0.2.0');
    }
}
